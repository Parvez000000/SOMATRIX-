/** Fixtures for authentication tests. */
import { generate } from "otplib";

import type { Role } from "@/generated/prisma/enums";
import { env } from "@/lib/env";
import { testOutbox } from "@/lib/providers/email";
import { hashPassword } from "@/lib/security/password";
import { NO_CONTEXT } from "@/server/requestContext";
import { confirmEnrolment, getOrCreatePendingEnrolment } from "@/server/repositories/mfa";
import { actorFromSession, login, resolveSession } from "@/server/repositories/sessions";

import { owner } from "./helpers";

export const ctx = NO_CONTEXT;
export const PASSWORD = "quiet garden lantern 42";

let n = 0;
export async function makeAccount(role: Role, opts: { status?: "ACTIVE" | "SUSPENDED" } = {}) {
  n += 1;
  const email = `${role.toLowerCase()}${n}@example.test`;
  const user = await owner.user.create({
    data: {
      email,
      name: `Test ${role} ${n}`,
      role,
      status: opts.status ?? "ACTIVE",
      passwordHash: await hashPassword(PASSWORD, env.PASSWORD_PEPPER),
    },
  });
  return { user, email };
}

export function totpAt(secret: string, now: Date): Promise<string> {
  return generate({ secret, epoch: Math.floor(now.getTime() / 1000) });
}

/** Signs in and enrols 2FA; returns a fully signed-in session, its actor and the TOTP secret. */
export async function signInWithMfa(email: string, now: Date) {
  const first = await login({ email, password: PASSWORD }, ctx, { now });
  if (!first.ok) throw new Error("login failed");
  const pending = await resolveSession(first.token, { now });
  const enrolment = await getOrCreatePendingEnrolment(pending!);
  const done = await confirmEnrolment(
    pending!,
    { code: await totpAt(enrolment!.secret, now) },
    ctx,
    now,
  );
  if (!done.ok) throw new Error("enrolment failed");
  const session = await resolveSession(done.session.token, { now });
  return {
    token: done.session.token,
    session: session!,
    actor: actorFromSession(session),
    secret: enrolment!.secret,
    recoveryCodes: done.recoveryCodes,
  };
}

/** The token from the last email whose link contains `path`. */
export function tokenFromOutbox(path: string): string {
  for (let i = testOutbox.length - 1; i >= 0; i--) {
    const m = testOutbox[i]!.text.match(new RegExp(`${path}\\?token=([A-Za-z0-9_-]{43})`));
    if (m) return m[1]!;
  }
  throw new Error(`no email with ${path}`);
}

export function clearOutbox(): void {
  testOutbox.length = 0;
}
