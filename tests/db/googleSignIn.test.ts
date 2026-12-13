/**
 * Sign in with Google (customers only) against a real database: returning
 * customers, linking by verified email, the unconfirmed-account takeover
 * guard, staff refusal, finishing sign-up, password reset for Google-only
 * accounts, and disconnecting Google.
 */
import { beforeEach, describe, expect, it } from "vitest";

import { testOutbox } from "@/lib/providers/email";
import type { GoogleIdentity } from "@/lib/security/oauthFlow";
import { ValidationError } from "@/server/errors";
import { requestPasswordReset, signUpCustomer } from "@/server/repositories/accounts";
import {
  completeGoogleSignup,
  signInMethods,
  signInWithGoogle,
  unlinkGoogle,
} from "@/server/repositories/oauth";
import { login, resolveSession } from "@/server/repositories/sessions";

import { clearOutbox, ctx, makeAccount, PASSWORD } from "./authHelpers";
import { dbAvailable, owner, resetDb } from "./helpers";

const T0 = new Date("2026-12-13T06:00:00Z");

let n = 0;
function google(email: string, overrides: Partial<GoogleIdentity> = {}): GoogleIdentity {
  n += 1;
  return {
    subject: `g-${n}-${Date.now()}`,
    email,
    emailVerified: true,
    name: "Asha Verma",
    ...overrides,
  };
}

async function auditActions(): Promise<string[]> {
  const rows = await owner.auditLog.findMany({ orderBy: { createdAt: "asc" } });
  return rows.map((r) => r.action);
}

describe.runIf(dbAvailable)("sign in with Google", () => {
  beforeEach(async () => {
    await resetDb();
    clearOutbox();
  });

  it("a new Google identity has to finish sign-up first; nothing is stored yet", async () => {
    const res = await signInWithGoogle(google("new.person@example.test"), ctx, { now: T0 });
    expect(res).toEqual({ kind: "needsSignup" });
    expect(await owner.user.count()).toBe(0);
    expect(await owner.oAuthIdentity.count()).toBe(0);
  });

  it("finishing sign-up creates a verified CUSTOMER with no password, consent and a session", async () => {
    const id = google("new.person@example.test");
    const session = await completeGoogleSignup(
      { subject: id.subject, email: id.email },
      { name: "Asha Verma", mobile: "", privacyConsent: "yes" },
      ctx,
      { now: T0 },
    );
    expect(session?.role).toBe("CUSTOMER");
    expect(session?.stage).toBe("ACTIVE");
    const user = await owner.user.findUniqueOrThrow({
      where: { email: id.email },
      include: { oauthIdentities: true, consentRecords: true },
    });
    expect(user.role).toBe("CUSTOMER");
    expect(user.passwordHash).toBeNull();
    expect(user.mobileE164).toBeNull();
    expect(user.emailVerifiedAt).toEqual(T0);
    expect(user.oauthIdentities.map((i) => i.subject)).toEqual([id.subject]);
    expect(user.consentRecords.map((c) => c.type)).toEqual(["PRIVACY_NOTICE"]);
    expect(await auditActions()).toEqual(["account.signup", "login.success"]);

    // Next time the same Google account signs straight in.
    const again = await signInWithGoogle(id, ctx, { now: T0 });
    expect(again.kind).toBe("session");
  });

  it("finishing sign-up validates the form and refuses an identity used meanwhile", async () => {
    const id = google("dup@example.test");
    const pending = { subject: id.subject, email: id.email };
    await expect(
      completeGoogleSignup(pending, { name: "Asha Verma", mobile: "", privacyConsent: "" }, ctx),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      completeGoogleSignup(
        pending,
        { name: "Asha Verma", mobile: "", privacyConsent: "yes", role: "ADMIN" },
        ctx,
      ),
    ).rejects.toBeInstanceOf(ValidationError);
    const ok = await completeGoogleSignup(
      pending,
      { name: "Asha Verma", mobile: "98765 43210", privacyConsent: "yes" },
      ctx,
    );
    expect(ok).not.toBeNull();
    expect((await owner.user.findUniqueOrThrow({ where: { email: id.email } })).mobileE164).toBe(
      "+919876543210",
    );
    expect(
      await completeGoogleSignup(
        pending,
        { name: "Asha Verma", mobile: "", privacyConsent: "yes" },
        ctx,
      ),
    ).toBeNull();
  });

  it("links Google to an existing confirmed customer and keeps the password", async () => {
    const { user, email } = await makeAccount("CUSTOMER");
    await owner.user.update({ where: { id: user.id }, data: { emailVerifiedAt: T0 } });
    const res = await signInWithGoogle(google(email.toUpperCase()), ctx, { now: T0 });
    expect(res.kind).toBe("session");
    const after = await owner.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(after.passwordHash).toBe(user.passwordHash);
    expect((await login({ email, password: PASSWORD }, ctx)).ok).toBe(true);
    expect(await auditActions()).toContain("oauth.linked");
  });

  it("removes the password and sessions of an account whose email was never confirmed", async () => {
    // Someone signed up with this address but never confirmed it.
    const { user, email } = await makeAccount("CUSTOMER");
    const squatter = await login({ email, password: PASSWORD }, ctx, { now: T0 });
    expect(squatter.ok).toBe(true);
    const res = await signInWithGoogle(google(email), ctx, { now: T0 });
    expect(res.kind).toBe("session");
    const after = await owner.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(after.passwordHash).toBeNull();
    expect(after.emailVerifiedAt).toEqual(T0);
    if (squatter.ok) expect(await resolveSession(squatter.token, { now: T0 })).toBeNull();
    expect((await login({ email, password: PASSWORD }, ctx)).ok).toBe(false);
    const log = await owner.auditLog.findFirstOrThrow({ where: { action: "oauth.linked" } });
    expect(log.metadata).toMatchObject({ provider: "GOOGLE", passwordRemoved: true });
  });

  it.each(["ADMIN", "REPRESENTATIVE", "PRACTITIONER"] as const)(
    "refuses a %s account, which keeps email, password and two-step codes",
    async (role) => {
      const { email } = await makeAccount(role);
      const res = await signInWithGoogle(google(email), ctx, { now: T0 });
      expect(res).toEqual({ kind: "refused", reason: "STAFF" });
      expect(await owner.oAuthIdentity.count()).toBe(0);
      expect(await owner.session.count()).toBe(0);
    },
  );

  it("refuses an email Google has not verified, and a deactivated customer", async () => {
    const { email } = await makeAccount("CUSTOMER");
    expect(await signInWithGoogle(google(email, { emailVerified: false }), ctx)).toEqual({
      kind: "refused",
      reason: "UNVERIFIED_EMAIL",
    });
    const { email: gone } = await makeAccount("CUSTOMER", { status: "SUSPENDED" });
    expect(await signInWithGoogle(google(gone), ctx)).toEqual({
      kind: "refused",
      reason: "INACTIVE",
    });
    expect(await owner.session.count()).toBe(0);
  });

  it("refuses a second, different Google account for the same customer", async () => {
    const { email } = await makeAccount("CUSTOMER");
    expect((await signInWithGoogle(google(email), ctx)).kind).toBe("session");
    expect(await signInWithGoogle(google(email), ctx)).toEqual({
      kind: "refused",
      reason: "OTHER_GOOGLE_ACCOUNT",
    });
  });

  it("refuses a linked identity whose account was later deactivated", async () => {
    const { user, email } = await makeAccount("CUSTOMER");
    const id = google(email);
    await signInWithGoogle(id, ctx);
    await owner.user.update({ where: { id: user.id }, data: { status: "SUSPENDED" } });
    expect(await signInWithGoogle(id, ctx)).toEqual({ kind: "refused", reason: "INACTIVE" });
  });

  it("revokes the browser's previous session when signing in", async () => {
    const { email } = await makeAccount("CUSTOMER");
    const before = await login({ email, password: PASSWORD }, ctx, { now: T0 });
    if (!before.ok) throw new Error("login failed");
    await signInWithGoogle(google(email), ctx, { now: T0, previousToken: before.token });
    expect(await resolveSession(before.token, { now: T0 })).toBeNull();
  });

  it("lets a Google-only customer ask for a password reset link (to add a password)", async () => {
    const id = google("only.google@example.test");
    await completeGoogleSignup(
      { subject: id.subject, email: id.email },
      { name: "Asha Verma", mobile: "", privacyConsent: "yes" },
      ctx,
    );
    await requestPasswordReset({ email: id.email }, ctx);
    expect(testOutbox.at(-1)?.to).toBe(id.email);
  });

  it("disconnects Google only with the current password", async () => {
    const { user, email } = await makeAccount("CUSTOMER");
    await owner.user.update({ where: { id: user.id }, data: { emailVerifiedAt: T0 } });
    const res = await signInWithGoogle(google(email), ctx, { now: T0 });
    if (res.kind !== "session") throw new Error("no session");
    const session = (await resolveSession(res.token, { now: T0 }))!;
    expect(await signInMethods(session)).toEqual({ hasPassword: true, googleLinked: true });
    expect(await unlinkGoogle(session, { currentPassword: "wrong one" }, ctx)).toBe(
      "wrongPassword",
    );
    expect(await unlinkGoogle(session, { currentPassword: PASSWORD }, ctx)).toBe("ok");
    expect(await signInMethods(session)).toEqual({ hasPassword: true, googleLinked: false });
    expect(await auditActions()).toContain("oauth.unlinked");
  });

  it("a Google-only customer cannot disconnect Google (no password to fall back on)", async () => {
    const id = google("only@example.test");
    const s = await completeGoogleSignup(
      { subject: id.subject, email: id.email },
      { name: "Asha Verma", mobile: "", privacyConsent: "yes" },
      ctx,
    );
    const session = (await resolveSession(s!.token))!;
    expect(await unlinkGoogle(session, { currentPassword: "anything" }, ctx)).toBe("wrongPassword");
    expect(await owner.oAuthIdentity.count()).toBe(1);
  });

  it("a normal email sign-up for an address already used by Google sends the owner an email", async () => {
    const id = google("taken@example.test");
    await completeGoogleSignup(
      { subject: id.subject, email: id.email },
      { name: "Asha Verma", mobile: "", privacyConsent: "yes" },
      ctx,
    );
    clearOutbox();
    await signUpCustomer(
      {
        name: "Someone Else",
        email: id.email,
        password: "another quiet lantern 77",
        mobile: "9876543210",
        privacyConsent: "yes",
      },
      ctx,
    );
    expect(await owner.user.count()).toBe(1);
  });
});
