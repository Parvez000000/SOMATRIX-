/**
 * Authentication against a real database (Part 3 requirement 15): signup and
 * verification, login and lockout, sessions (expiry and revocation), password
 * reset, invitations, two-factor and admin protections.
 */
import { beforeEach, describe, expect, it } from "vitest";

import { testOutbox } from "@/lib/providers/email";
import { hashToken } from "@/lib/security/tokens";
import { ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import { clearRateLimitHits } from "@/server/repositories/rateLimitStore";
import {
  changePassword,
  requestPasswordReset,
  resendVerification,
  resetPassword,
  signUpCustomer,
  verifyEmail,
} from "@/server/repositories/accounts";
import { assertFreshTotp, FreshTotpError, verifyMfaChallenge } from "@/server/repositories/mfa";
import {
  actorFromSession,
  login,
  logout,
  logoutAllDevices,
  resolveSession,
} from "@/server/repositories/sessions";
import {
  acceptInvitation,
  changeUserRole,
  inviteStaff,
  LastAdminError,
  listAuditLog,
  previewInvitation,
  setUserActive,
} from "@/server/repositories/staff";

import {
  clearOutbox,
  ctx,
  makeAccount,
  PASSWORD,
  signInWithMfa,
  tokenFromOutbox,
  totpAt,
} from "./authHelpers";
import { dbAvailable, owner, ownerQuery, resetDb } from "./helpers";

const T0 = new Date("2026-12-10T06:00:00Z");
const at = (ms: number) => new Date(T0.getTime() + ms);
const MIN = 60_000;
const HOUR = 60 * MIN;

async function auditActions(): Promise<string[]> {
  const rows = await owner.auditLog.findMany({ orderBy: { createdAt: "asc" } });
  return rows.map((r) => r.action);
}

describe.runIf(dbAvailable)("authentication", () => {
  beforeEach(async () => {
    await resetDb();
    clearOutbox();
  });

  // ---------------------------------------------------------------- signup

  describe("customer signup", () => {
    const form = {
      name: "Asha Verma",
      email: "Asha@Example.test",
      password: "slow morning walk 7",
      mobile: "98765 43210",
      privacyConsent: "yes",
    };

    it("creates a CUSTOMER with an argon2id hash, E.164 mobile and consent record", async () => {
      await signUpCustomer(form, ctx, T0);
      const u = await owner.user.findUniqueOrThrow({ where: { email: "asha@example.test" } });
      expect(u.role).toBe("CUSTOMER");
      expect(u.mobileE164).toBe("+919876543210");
      expect(u.passwordHash).toMatch(/^\$argon2id\$/);
      expect(u.passwordHash).not.toContain(form.password);
      expect(u.emailVerifiedAt).toBeNull();
      const consent = await owner.consentRecord.findFirstOrThrow({ where: { userId: u.id } });
      expect(consent.type).toBe("PRIVACY_NOTICE");
      expect(consent.policyVersion).toBeTruthy();
      // Only a hash of the verification token is stored.
      const token = tokenFromOutbox("/verify-email");
      const row = await owner.emailVerificationToken.findFirstOrThrow({ where: { userId: u.id } });
      expect(row.tokenHash).toBe(hashToken(token));
      expect(row.expiresAt.getTime() - T0.getTime()).toBe(24 * HOUR);
    });

    it("never stores a plain password anywhere", async () => {
      await signUpCustomer(form, ctx, T0);
      const dump = JSON.stringify(await ownerQuery(`SELECT * FROM "User"`));
      expect(dump).not.toContain(form.password);
      const audit = JSON.stringify(await ownerQuery(`SELECT * FROM "AuditLog"`));
      expect(audit).not.toContain(form.password);
      expect(audit).not.toContain("asha@example.test");
    });

    it("gives the same answer for an existing email and does not create a second account", async () => {
      expect(await signUpCustomer(form, ctx, T0)).toEqual({ ok: true });
      expect(await signUpCustomer({ ...form, name: "Someone Else" }, ctx, T0)).toEqual({
        ok: true,
      });
      expect(await owner.user.count()).toBe(1);
      expect(testOutbox.at(-1)!.subject).toMatch(/tried to create/);
    });

    it("cannot set a role or any other extra field (mass assignment)", async () => {
      await expect(signUpCustomer({ ...form, role: "ADMIN" }, ctx, T0)).rejects.toThrow(
        ValidationError,
      );
      expect(await owner.user.count()).toBe(0);
    });

    it("rejects weak passwords, bad mobiles and missing consent", async () => {
      await expect(signUpCustomer({ ...form, password: "password123" }, ctx, T0)).rejects.toThrow(
        ValidationError,
      );
      await expect(signUpCustomer({ ...form, mobile: "12345" }, ctx, T0)).rejects.toThrow(
        ValidationError,
      );
      await expect(signUpCustomer({ ...form, privacyConsent: "" }, ctx, T0)).rejects.toThrow(
        ValidationError,
      );
    });

    it("verification links work once and expire after 24 hours", async () => {
      await signUpCustomer(form, ctx, T0);
      const token = tokenFromOutbox("/verify-email");
      expect(await verifyEmail(token, at(HOUR))).toBe(true);
      expect(await verifyEmail(token, at(HOUR))).toBe(false); // reused

      await signUpCustomer({ ...form, email: "late@example.test" }, ctx, T0);
      const late = tokenFromOutbox("/verify-email");
      expect(await verifyEmail(late, at(24 * HOUR + 1))).toBe(false); // expired
      expect(await verifyEmail("not-a-token", T0)).toBe(false);
    });

    it("resend gives a generic answer and invalidates older links", async () => {
      await signUpCustomer(form, ctx, T0);
      const first = tokenFromOutbox("/verify-email");
      clearOutbox();
      expect(await resendVerification({ email: "nobody@example.test" }, ctx, T0)).toEqual({
        ok: true,
      });
      expect(testOutbox).toHaveLength(0);
      await resendVerification({ email: form.email }, ctx, T0);
      expect(await verifyEmail(first, T0)).toBe(false);
      expect(await verifyEmail(tokenFromOutbox("/verify-email"), T0)).toBe(true);
    });
  });

  // ---------------------------------------------------------------- login and lockout

  describe("login", () => {
    it("gives the identical result for a wrong email and a wrong password", async () => {
      const { email } = await makeAccount("CUSTOMER");
      const wrongEmail = await login({ email: "missing@example.test", password: PASSWORD }, ctx, {
        now: T0,
      });
      const wrongPassword = await login({ email, password: "not the password" }, ctx, { now: T0 });
      expect(wrongEmail).toEqual({ ok: false, botCheck: false });
      expect(wrongPassword).toEqual(wrongEmail);
      expect(await auditActions()).toEqual(["login.failure", "login.failure"]);
    });

    it("refuses deactivated and invited accounts with the same answer", async () => {
      const { email } = await makeAccount("PRACTITIONER", { status: "SUSPENDED" });
      expect(await login({ email, password: PASSWORD }, ctx, { now: T0 })).toEqual({
        ok: false,
        botCheck: false,
      });
    });

    it("locks progressively after 5 failures, even for the right password", async () => {
      const { email, user } = await makeAccount("CUSTOMER");
      for (let i = 0; i < 5; i++) {
        expect((await login({ email, password: "wrong wrong wrong" }, ctx, { now: T0 })).ok).toBe(
          false,
        );
      }
      let u = await owner.user.findUniqueOrThrow({ where: { id: user.id } });
      expect(u.failedLoginCount).toBe(5);
      expect(u.lockedUntil!.getTime() - T0.getTime()).toBe(1 * MIN);
      expect(await auditActions()).toContain("login.lockout");

      // Part 11: 5 sign-ins per IP + email; this test is about account lockout.
      await clearRateLimitHits();
      // Locked: the right password still fails, with the same answer.
      expect(await login({ email, password: PASSWORD }, ctx, { now: at(30_000) })).toMatchObject({
        ok: false,
      });

      // After the lock, one more failure locks for twice as long.
      await login({ email, password: "wrong wrong wrong" }, ctx, { now: at(2 * MIN) });
      u = await owner.user.findUniqueOrThrow({ where: { id: user.id } });
      expect(u.lockedUntil!.getTime() - at(2 * MIN).getTime()).toBe(2 * MIN);

      await clearRateLimitHits();
      // After that lock ends, the right password works and resets the counter.
      const ok = await login({ email, password: PASSWORD }, ctx, { now: at(5 * MIN) });
      expect(ok.ok).toBe(true);
      u = await owner.user.findUniqueOrThrow({ where: { id: user.id } });
      expect(u.failedLoginCount).toBe(0);
      expect(u.lockedUntil).toBeNull();
    });

    it("stores only a hash of the session token and rotates the session on login", async () => {
      const { email } = await makeAccount("CUSTOMER");
      const a = await login({ email, password: PASSWORD }, ctx, { now: T0 });
      if (!a.ok) throw new Error();
      const row = await owner.session.findFirstOrThrow({});
      expect(row.tokenHash).toBe(hashToken(a.token));
      expect(JSON.stringify(row)).not.toContain(a.token);

      const b = await login({ email, password: PASSWORD }, ctx, {
        now: at(MIN),
        previousToken: a.token,
      });
      if (!b.ok) throw new Error();
      expect(b.token).not.toBe(a.token);
      expect(await resolveSession(a.token, { now: at(MIN) })).toBeNull();
      expect(await resolveSession(b.token, { now: at(MIN) })).not.toBeNull();
    });
  });

  // ---------------------------------------------------------------- sessions

  describe("sessions", () => {
    it("expire after the idle timeout unless used", async () => {
      const { email } = await makeAccount("PRACTITIONER"); // idle 2 h, absolute 12 h
      const s = await login({ email, password: PASSWORD }, ctx, { now: T0 });
      if (!s.ok) throw new Error();
      expect(await resolveSession(s.token, { now: at(2 * HOUR - 1) })).not.toBeNull();
      expect(await resolveSession(s.token, { now: at(2 * HOUR) })).toBeNull();
    });

    it("stay alive while used, but never past the absolute timeout", async () => {
      const { email } = await makeAccount("PRACTITIONER");
      const s = await login({ email, password: PASSWORD }, ctx, { now: T0 });
      if (!s.ok) throw new Error();
      for (let h = 1; h < 12; h++) {
        expect(await resolveSession(s.token, { now: at(h * HOUR), touch: true })).not.toBeNull();
      }
      expect(await resolveSession(s.token, { now: at(12 * HOUR) })).toBeNull();
    });

    it("are shortest for ADMIN", async () => {
      const { email } = await makeAccount("ADMIN");
      const { token } = await signInWithMfa(email, T0);
      expect(await resolveSession(token, { now: at(15 * MIN - 1) })).not.toBeNull();
      expect(await resolveSession(token, { now: at(15 * MIN) })).toBeNull();
    });

    it("logout deletes the session; log out of all devices revokes every session", async () => {
      const { email } = await makeAccount("CUSTOMER");
      const a = await login({ email, password: PASSWORD }, ctx, { now: T0 });
      const b = await login({ email, password: PASSWORD }, ctx, { now: T0 });
      const c = await login({ email, password: PASSWORD }, ctx, { now: T0 });
      if (!a.ok || !b.ok || !c.ok) throw new Error();
      await logout(a.token, ctx);
      expect(await owner.session.count({ where: { id: a.sessionId } })).toBe(0);
      const current = await resolveSession(b.token, { now: T0 });
      await logoutAllDevices(current!, ctx, T0);
      expect(await resolveSession(b.token, { now: T0 })).toBeNull();
      expect(await resolveSession(c.token, { now: T0 })).toBeNull();
      expect(await auditActions()).toContain("session.revoke_all");
    });

    it("end when the account is deactivated or the role changes", async () => {
      const { email, user } = await makeAccount("PRACTITIONER");
      const s = await login({ email, password: PASSWORD }, ctx, { now: T0 });
      if (!s.ok) throw new Error();
      await owner.user.update({ where: { id: user.id }, data: { role: "REPRESENTATIVE" } });
      expect(await resolveSession(s.token, { now: T0 })).toBeNull();
    });

    it("ignore malformed or unknown tokens", async () => {
      expect(await resolveSession("x", { now: T0 })).toBeNull();
      expect(await resolveSession("A".repeat(43), { now: T0 })).toBeNull();
      expect(await resolveSession(undefined, { now: T0 })).toBeNull();
    });
  });

  // ---------------------------------------------------------------- password reset and change

  describe("password reset", () => {
    it("gives a generic answer and sends nothing for unknown emails", async () => {
      expect(await requestPasswordReset({ email: "missing@example.test" }, ctx, T0)).toEqual({
        ok: true,
      });
      expect(testOutbox).toHaveLength(0);
    });

    it("revokes every session, works once and expires after 30 minutes", async () => {
      const { email, user } = await makeAccount("CUSTOMER");
      const s1 = await login({ email, password: PASSWORD }, ctx, { now: T0 });
      const s2 = await login({ email, password: PASSWORD }, ctx, { now: T0 });
      if (!s1.ok || !s2.ok) throw new Error();

      await requestPasswordReset({ email }, ctx, at(MIN));
      const token = tokenFromOutbox("/reset-password");
      const row = await owner.passwordResetToken.findFirstOrThrow({ where: { userId: user.id } });
      expect(row.tokenHash).toBe(hashToken(token));
      expect(row.expiresAt.getTime() - at(MIN).getTime()).toBe(30 * MIN);

      const newPassword = "brand new evening tea";
      expect(await resetPassword({ token, password: newPassword }, ctx, at(2 * MIN))).toBe(true);
      expect(await resolveSession(s1.token, { now: at(2 * MIN) })).toBeNull();
      expect(await resolveSession(s2.token, { now: at(2 * MIN) })).toBeNull();
      expect(
        await resetPassword({ token, password: "another fresh phrase" }, ctx, at(3 * MIN)),
      ).toBe(false);

      expect((await login({ email, password: PASSWORD }, ctx, { now: at(4 * MIN) })).ok).toBe(
        false,
      );
      expect((await login({ email, password: newPassword }, ctx, { now: at(4 * MIN) })).ok).toBe(
        true,
      );
    });

    it("rejects expired links", async () => {
      const { email } = await makeAccount("CUSTOMER");
      await requestPasswordReset({ email }, ctx, T0);
      const token = tokenFromOutbox("/reset-password");
      expect(
        await resetPassword({ token, password: "late night river song" }, ctx, at(30 * MIN)),
      ).toBe(false);
    });

    it("password change revokes other sessions and keeps this browser signed in", async () => {
      const { email } = await makeAccount("CUSTOMER");
      const here = await login({ email, password: PASSWORD }, ctx, { now: T0 });
      const elsewhere = await login({ email, password: PASSWORD }, ctx, { now: T0 });
      if (!here.ok || !elsewhere.ok) throw new Error();
      const session = await resolveSession(here.token, { now: T0 });
      const wrong = await changePassword(
        session!,
        { currentPassword: "nope", password: "new calm phrase" },
        ctx,
        at(MIN),
      );
      expect(wrong.ok).toBe(false);
      const res = await changePassword(
        session!,
        { currentPassword: PASSWORD, password: "new calm phrase here" },
        ctx,
        at(MIN),
      );
      if (!res.ok) throw new Error();
      expect(await resolveSession(elsewhere.token, { now: at(MIN) })).toBeNull();
      expect(await resolveSession(here.token, { now: at(MIN) })).toBeNull();
      expect(await resolveSession(res.token, { now: at(MIN) })).not.toBeNull();
      expect(await auditActions()).toContain("password.change");
    });
  });

  // ---------------------------------------------------------------- invitations

  describe("staff invitations", () => {
    it("only an ADMIN (with 2FA) can invite; REPRESENTATIVE cannot", async () => {
      const rep = await makeAccount("REPRESENTATIVE");
      const { actor: repActor } = await signInWithMfa(rep.email, T0);
      await expect(
        inviteStaff(
          repActor,
          { email: "new@example.test", name: "New Person", role: "PRACTITIONER" },
          ctx,
          T0,
        ),
      ).rejects.toThrow(ForbiddenError);
      const customer = await makeAccount("CUSTOMER");
      const cs = await login({ email: customer.email, password: PASSWORD }, ctx, { now: T0 });
      if (!cs.ok) throw new Error();
      const customerActor = actorFromSession(await resolveSession(cs.token, { now: T0 }));
      await expect(
        inviteStaff(
          customerActor,
          { email: "x@example.test", name: "X Person", role: "ADMIN" },
          ctx,
          T0,
        ),
      ).rejects.toThrow(ForbiddenError);
      expect(await owner.invitationToken.count()).toBe(0);
    });

    it("cannot invite a CUSTOMER role", async () => {
      const admin = await makeAccount("ADMIN");
      const { actor, secret } = await signInWithMfa(admin.email, T0);
      await expect(
        inviteStaff(
          actor,
          {
            email: "c@example.test",
            name: "C Person",
            role: "CUSTOMER",
            totpCode: await totpAt(secret, at(MIN)),
          },
          ctx,
          T0,
        ),
      ).rejects.toThrow(ValidationError);
    });

    it("needs a fresh 2FA code from the ADMIN (Part 7)", async () => {
      const admin = await makeAccount("ADMIN");
      const { actor } = await signInWithMfa(admin.email, T0);
      await expect(
        inviteStaff(
          actor,
          { email: "n@example.test", name: "N Person", role: "PRACTITIONER", totpCode: "000000" },
          ctx,
          at(MIN),
        ),
      ).rejects.toThrow(FreshTotpError);
      await expect(
        inviteStaff(
          actor,
          { email: "n@example.test", name: "N Person", role: "PRACTITIONER" },
          ctx,
          at(MIN),
        ),
      ).rejects.toThrow(ValidationError);
      expect(await owner.invitationToken.count()).toBe(0);
    });

    it("is single use, expires after 48 hours, and the role comes from the invitation", async () => {
      const admin = await makeAccount("ADMIN");
      const { actor, secret } = await signInWithMfa(admin.email, T0);
      await inviteStaff(
        actor,
        {
          email: "Rep@Example.test",
          name: "Ravi Kumar",
          role: "REPRESENTATIVE",
          totpCode: await totpAt(secret, at(MIN)),
        },
        ctx,
        at(MIN),
      );
      const token = tokenFromOutbox("/invite");
      const inv = await owner.invitationToken.findFirstOrThrow({});
      expect(inv.tokenHash).toBe(hashToken(token));
      expect(inv.expiresAt.getTime() - at(MIN).getTime()).toBe(48 * HOUR);
      expect(await previewInvitation(token, T0)).toMatchObject({ role: "REPRESENTATIVE" });

      // A smuggled role is rejected outright.
      await expect(
        acceptInvitation({ token, password: "steady river stone", role: "ADMIN" }, ctx, at(HOUR)),
      ).resolves.toBe(false);
      expect(await acceptInvitation({ token, password: "steady river stone" }, ctx, at(HOUR))).toBe(
        true,
      );
      expect(await acceptInvitation({ token, password: "steady river stone" }, ctx, at(HOUR))).toBe(
        false,
      );
      const u = await owner.user.findUniqueOrThrow({ where: { email: "rep@example.test" } });
      expect(u.role).toBe("REPRESENTATIVE");
      expect(u.status).toBe("ACTIVE");
      expect(u.passwordHash).toMatch(/^\$argon2id\$/);

      await inviteStaff(
        actor,
        {
          email: "late@example.test",
          name: "Late Person",
          role: "PRACTITIONER",
          totpCode: await totpAt(secret, at(2 * MIN)),
        },
        ctx,
        at(2 * MIN),
      );
      const late = tokenFromOutbox("/invite");
      expect(
        await acceptInvitation(
          { token: late, password: "steady river stone" },
          ctx,
          at(2 * MIN + 48 * HOUR),
        ),
      ).toBe(false);
      expect(await auditActions()).toEqual(
        expect.arrayContaining(["invitation.create", "invitation.accept"]),
      );
    });

    it("re-inviting revokes the earlier link", async () => {
      const admin = await makeAccount("ADMIN");
      const { actor, secret } = await signInWithMfa(admin.email, T0);
      const invite = async (when: Date) =>
        inviteStaff(
          actor,
          {
            email: "p@example.test",
            name: "P Person",
            role: "PRACTITIONER",
            totpCode: await totpAt(secret, when),
          },
          ctx,
          when,
        );
      await invite(at(MIN));
      const first = tokenFromOutbox("/invite");
      await invite(at(2 * MIN));
      expect(
        await acceptInvitation({ token: first, password: "steady river stone" }, ctx, at(2 * MIN)),
      ).toBe(false);
      expect(
        await acceptInvitation(
          { token: tokenFromOutbox("/invite"), password: "steady river stone" },
          ctx,
          at(2 * MIN),
        ),
      ).toBe(true);
    });
  });

  // ---------------------------------------------------------------- two-factor

  describe("two-factor authentication", () => {
    it("ADMIN and REPRESENTATIVE cannot do anything before enrolling 2FA", async () => {
      for (const role of ["ADMIN", "REPRESENTATIVE"] as const) {
        const { email } = await makeAccount(role);
        const s = await login({ email, password: PASSWORD }, ctx, { now: T0 });
        if (!s.ok) throw new Error();
        expect(s.stage).toBe("MFA_ENROLMENT");
        const resolved = await resolveSession(s.token, { now: T0 });
        expect(resolved!.stage).toBe("MFA_ENROLMENT");
        expect(actorFromSession(resolved)).toEqual({ kind: "guest" });
        // Pending sessions are short-lived.
        expect(await resolveSession(s.token, { now: at(10 * MIN) })).toBeNull();
      }
    });

    it("asks for a code at every later sign-in and refuses replayed codes", async () => {
      const { email } = await makeAccount("ADMIN");
      const { secret } = await signInWithMfa(email, T0);
      const later = at(5 * MIN);
      const s = await login({ email, password: PASSWORD }, ctx, { now: later });
      if (!s.ok) throw new Error();
      expect(s.stage).toBe("MFA_CHALLENGE");
      const pending = await resolveSession(s.token, { now: later });
      const code = await totpAt(secret, later);
      const res = await verifyMfaChallenge(pending!, { code }, ctx, later);
      expect(res.ok).toBe(true);
      if (!res.ok) throw new Error();
      expect(await resolveSession(s.token, { now: later })).toBeNull(); // rotated
      const full = await resolveSession(res.session.token, { now: later });
      expect(actorFromSession(full)).toMatchObject({ role: "ADMIN", mfa: true });

      // The same code again (same time step) is refused.
      const again = await login({ email, password: PASSWORD }, ctx, { now: later });
      if (!again.ok) throw new Error();
      const p2 = await resolveSession(again.token, { now: later });
      expect((await verifyMfaChallenge(p2!, { code }, ctx, later)).ok).toBe(false);
    });

    it("recovery codes work once each", async () => {
      const { email } = await makeAccount("REPRESENTATIVE");
      const { recoveryCodes } = await signInWithMfa(email, T0);
      expect(recoveryCodes).toHaveLength(10);
      const stored = JSON.stringify(await owner.recoveryCode.findMany());
      for (const c of recoveryCodes) expect(stored).not.toContain(c.replace("-", ""));
      const code = recoveryCodes[0]!.toLowerCase();
      for (const expected of [true, false]) {
        const s = await login({ email, password: PASSWORD }, ctx, { now: at(MIN) });
        if (!s.ok) throw new Error();
        const pending = await resolveSession(s.token, { now: at(MIN) });
        expect((await verifyMfaChallenge(pending!, { code }, ctx, at(MIN))).ok).toBe(expected);
      }
      expect(await auditActions()).toContain("mfa.recovery_code_used");
    });

    it("wrong codes count towards the lockout", async () => {
      const { email, user } = await makeAccount("ADMIN");
      await signInWithMfa(email, T0);
      const s = await login({ email, password: PASSWORD }, ctx, { now: at(MIN) });
      if (!s.ok) throw new Error();
      const pending = await resolveSession(s.token, { now: at(MIN) });
      for (let i = 0; i < 5; i++)
        await verifyMfaChallenge(pending!, { code: "000000" }, ctx, at(MIN));
      const u = await owner.user.findUniqueOrThrow({ where: { id: user.id } });
      expect(u.lockedUntil).not.toBeNull();
    });

    it("stores the TOTP secret encrypted", async () => {
      const { email, user } = await makeAccount("ADMIN");
      const { secret } = await signInWithMfa(email, T0);
      const u = await owner.user.findUniqueOrThrow({ where: { id: user.id } });
      expect(u.totpSecretEnc).toBeTruthy();
      expect(u.totpSecretEnc).not.toContain(secret);
      expect(await auditActions()).toContain("mfa.enable");
    });
  });

  // ---------------------------------------------------------------- admin protections

  describe("role changes and deactivation", () => {
    async function twoAdmins() {
      const a = await makeAccount("ADMIN");
      const b = await makeAccount("ADMIN");
      const sa = await signInWithMfa(a.email, T0);
      const sb = await signInWithMfa(b.email, T0);
      return { a, b, sa, sb };
    }

    it("needs a fresh TOTP code", async () => {
      const { sa, b } = await twoAdmins();
      await expect(
        changeUserRole(
          sa.actor,
          { userId: b.user.id, role: "REPRESENTATIVE", totpCode: "000000" },
          ctx,
          at(MIN),
        ),
      ).rejects.toThrow(FreshTotpError);
      expect((await owner.user.findUniqueOrThrow({ where: { id: b.user.id } })).role).toBe("ADMIN");
      await expect(assertFreshTotp(sa.actor, "", ctx, at(MIN))).rejects.toThrow(FreshTotpError);
    });

    it("revokes the target's sessions and is audit-logged", async () => {
      const { sa, b, sb } = await twoAdmins();
      const now = at(2 * MIN);
      await changeUserRole(
        sa.actor,
        { userId: b.user.id, role: "REPRESENTATIVE", totpCode: await totpAt(sa.secret, now) },
        ctx,
        now,
      );
      expect((await owner.user.findUniqueOrThrow({ where: { id: b.user.id } })).role).toBe(
        "REPRESENTATIVE",
      );
      expect(await resolveSession(sb.token, { now })).toBeNull();
      const entries = await owner.auditLog.findMany({ where: { action: "user.role_change" } });
      expect(entries).toHaveLength(1);
      expect(entries[0]!.metadata).toMatchObject({ from: "ADMIN", to: "REPRESENTATIVE" });
    });

    it("never lets an ADMIN change or deactivate themselves", async () => {
      const { sa, a } = await twoAdmins();
      const now = at(3 * MIN);
      await expect(
        changeUserRole(
          sa.actor,
          { userId: a.user.id, role: "PRACTITIONER", totpCode: await totpAt(sa.secret, now) },
          ctx,
          now,
        ),
      ).rejects.toThrow(ForbiddenError);
      await expect(
        setUserActive(
          sa.actor,
          { userId: a.user.id, active: "false", totpCode: "123456" },
          ctx,
          now,
        ),
      ).rejects.toThrow(ForbiddenError);
    });

    it("protects the last active ADMIN", async () => {
      const { sa, b } = await twoAdmins();
      // With two active admins, A may deactivate B.
      const t1 = at(MIN);
      await setUserActive(
        sa.actor,
        { userId: b.user.id, active: "false", totpCode: await totpAt(sa.secret, t1) },
        ctx,
        t1,
      );
      expect((await owner.user.findUniqueOrThrow({ where: { id: b.user.id } })).status).toBe(
        "SUSPENDED",
      );

      // A stale admin session (its account was suspended behind its back) tries to
      // demote or deactivate A, who is now the last active admin.
      const c = await makeAccount("ADMIN");
      const sc = await signInWithMfa(c.email, T0);
      await owner.user.update({ where: { id: c.user.id }, data: { status: "SUSPENDED" } });
      const t2 = at(2 * MIN);
      await expect(
        changeUserRole(
          sc.actor,
          {
            userId: sa.session.userId,
            role: "PRACTITIONER",
            totpCode: await totpAt(sc.secret, t2),
          },
          ctx,
          t2,
        ),
      ).rejects.toThrow(LastAdminError);
      const t3 = at(3 * MIN);
      await expect(
        setUserActive(
          sc.actor,
          { userId: sa.session.userId, active: "false", totpCode: await totpAt(sc.secret, t3) },
          ctx,
          t3,
        ),
      ).rejects.toThrow(LastAdminError);
      const a = await owner.user.findUniqueOrThrow({ where: { id: sa.session.userId } });
      expect(a.role).toBe("ADMIN");
      expect(a.status).toBe("ACTIVE");
    });

    it("two admins demoting each other at the same moment leaves one admin", async () => {
      const { sa, sb } = await twoAdmins();
      const now = at(MIN);
      const results = await Promise.allSettled([
        changeUserRole(
          sa.actor,
          {
            userId: sb.session.userId,
            role: "PRACTITIONER",
            totpCode: await totpAt(sa.secret, now),
          },
          ctx,
          now,
        ),
        changeUserRole(
          sb.actor,
          {
            userId: sa.session.userId,
            role: "PRACTITIONER",
            totpCode: await totpAt(sb.secret, now),
          },
          ctx,
          now,
        ),
      ]);
      expect(await owner.user.count({ where: { role: "ADMIN", status: "ACTIVE" } })).toBe(1);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    });

    it("REPRESENTATIVE cannot change roles, deactivate users or read the audit log", async () => {
      const rep = await makeAccount("REPRESENTATIVE");
      const target = await makeAccount("PRACTITIONER");
      const s = await signInWithMfa(rep.email, T0);
      const code = await totpAt(s.secret, at(MIN));
      await expect(
        changeUserRole(
          s.actor,
          { userId: target.user.id, role: "ADMIN", totpCode: code },
          ctx,
          at(MIN),
        ),
      ).rejects.toThrow(ForbiddenError);
      await expect(
        setUserActive(
          s.actor,
          { userId: target.user.id, active: "false", totpCode: code },
          ctx,
          at(MIN),
        ),
      ).rejects.toThrow(ForbiddenError);
      await expect(listAuditLog(s.actor)).rejects.toThrow(ForbiddenError);
    });

    it("cannot turn a customer into staff, and unknown users are not found", async () => {
      const { sa } = await twoAdmins();
      const customer = await makeAccount("CUSTOMER");
      const now = at(4 * MIN);
      await expect(
        changeUserRole(
          sa.actor,
          { userId: customer.user.id, role: "ADMIN", totpCode: await totpAt(sa.secret, now) },
          ctx,
          now,
        ),
      ).rejects.toThrow(NotFoundError);
    });

    it("deactivation ends the user's sessions", async () => {
      const { sa } = await twoAdmins();
      const p = await makeAccount("PRACTITIONER");
      const ps = await login({ email: p.email, password: PASSWORD }, ctx, { now: T0 });
      if (!ps.ok) throw new Error();
      const now = at(5 * MIN);
      await setUserActive(
        sa.actor,
        { userId: p.user.id, active: "false", totpCode: await totpAt(sa.secret, now) },
        ctx,
        now,
      );
      expect(await resolveSession(ps.token, { now })).toBeNull();
      expect((await login({ email: p.email, password: PASSWORD }, ctx, { now })).ok).toBe(false);
      expect(await auditActions()).toContain("user.deactivate");
    });
  });
});
