/**
 * Session helpers for pages and server actions (Next.js glue around
 * src/server/repositories/sessions.ts). Every protected page and action calls
 * one of the `require*` helpers: the proxy gate alone is never enough.
 */
import "server-only";

import { io } from "next/cache";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";

import type { Role } from "@/generated/prisma/enums";
import {
  clearedSessionCookieOptions,
  SESSION_COOKIE_NAME,
  sessionCookieOptions,
} from "@/lib/security/sessionCookie";
import type { Actor, UserActor } from "@/server/authz/actor";
import {
  actorFromSession,
  type ResolvedSession,
  resolveSession,
} from "@/server/repositories/sessions";

/** The current session (any stage), resolved once per request. */
export const getSession = cache(async (): Promise<ResolvedSession | null> => {
  const jar = await cookies();
  // Session checks read the clock and the database: always at request time.
  await io();
  return resolveSession(jar.get(SESSION_COOKIE_NAME)?.value, { touch: true });
});

export async function getSessionToken(): Promise<string | null> {
  return (await cookies()).get(SESSION_COOKIE_NAME)?.value ?? null;
}

/** The actor for policy checks: GUEST unless fully signed in. */
export async function getActor(): Promise<Actor> {
  return actorFromSession(await getSession());
}

export type ActiveSession = ResolvedSession & { stage: "ACTIVE" };

/** Any fully signed-in user. Sends others to sign in or to finish 2FA. */
export async function requireActiveSession(): Promise<ActiveSession> {
  const s = await getSession();
  if (!s) redirect("/login");
  if (s.stage === "MFA_CHALLENGE") redirect("/login/2fa");
  if (s.stage === "MFA_ENROLMENT") redirect("/login/setup-2fa");
  return s as ActiveSession;
}

/**
 * A fully signed-in user with one of the roles. Anyone else gets a 404, so
 * staff areas do not reveal that they exist.
 */
export async function requireRoleOr404(
  roles: readonly Role[],
): Promise<{ session: ActiveSession; actor: UserActor }> {
  const s = await getSession();
  if (!s || !roles.includes(s.role)) notFound();
  if (s.stage === "MFA_CHALLENGE") redirect("/login/2fa");
  if (s.stage === "MFA_ENROLMENT") redirect("/login/setup-2fa");
  return { session: s as ActiveSession, actor: actorFromSession(s) as UserActor };
}

/** A fully signed-in user with one of the roles, else redirect to sign in (non-hidden areas). */
export async function requireRoleOrLogin(
  roles: readonly Role[],
): Promise<{ session: ActiveSession; actor: UserActor }> {
  const s = await requireActiveSession();
  if (!roles.includes(s.role)) notFound();
  return { session: s, actor: actorFromSession(s) as UserActor };
}

export async function setSessionCookie(token: string, expiresAt: Date): Promise<void> {
  (await cookies()).set(SESSION_COOKIE_NAME, token, sessionCookieOptions(expiresAt));
}

export async function clearSessionCookie(): Promise<void> {
  (await cookies()).set(SESSION_COOKIE_NAME, "", clearedSessionCookieOptions());
}
