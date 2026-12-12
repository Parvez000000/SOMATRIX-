/**
 * Bot check adapter (Cloudflare Turnstile, Part 11). CLAUDE.md: external
 * services go through src/lib/providers.
 *
 * The browser widget (src/components/forms/BotCheck.tsx) puts a single-use
 * token in the form; the server sends it to Turnstile's siteverify API with
 * TURNSTILE_SECRET_KEY and accepts it only when Turnstile says it is valid,
 * it was issued for this site's hostname and for the expected form (action).
 *
 * Without TURNSTILE_SECRET_KEY the check is skipped, which the env schema
 * allows only in development. Anywhere else, a missing key fails closed.
 * The token and the secret are never logged.
 */
import "server-only";

import { env } from "@/lib/env";

export const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/** The forms that use the check. Sent to Turnstile as the widget's `action`. */
export type BotCheckAction = "booking" | "contact" | "signup" | "track" | "login";

export class BotCheckFailedError extends Error {
  readonly code = "BOT_CHECK_FAILED";
  constructor() {
    super(
      "We could not check that this request came from a person. Please complete the security check and try again.",
    );
    this.name = "BotCheckFailedError";
  }
}

interface SiteverifyReply {
  success?: unknown;
  hostname?: unknown;
  action?: unknown;
}

/** Pure part of the check, unit tested: is this siteverify reply acceptable? */
export function acceptSiteverify(
  reply: SiteverifyReply | null,
  expected: { hostname: string; action: BotCheckAction; strict: boolean },
): boolean {
  if (!reply || reply.success !== true) return false;
  // Cloudflare's published test keys answer hostname "example.com" and no
  // action, so these two checks apply outside development only.
  if (!expected.strict) return true;
  return reply.hostname === expected.hostname && reply.action === expected.action;
}

/** True when the bot check is switched on (a secret key is configured). */
export function botCheckEnabled(): boolean {
  return Boolean(env.TURNSTILE_SECRET_KEY);
}

export async function verifyBotCheck(
  token: string | undefined | null,
  action: BotCheckAction,
): Promise<boolean> {
  const secret = env.TURNSTILE_SECRET_KEY;
  if (!secret) return env.APP_ENV === "development";
  if (typeof token !== "string" || token.length < 1 || token.length > 2048) return false;
  try {
    const res = await fetch(env.TURNSTILE_VERIFY_URL ?? SITEVERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ secret, response: token }),
      signal: AbortSignal.timeout(5000),
      cache: "no-store",
    });
    if (!res.ok) return false;
    const reply = (await res.json().catch(() => null)) as SiteverifyReply | null;
    return acceptSiteverify(reply, {
      hostname: new URL(env.APP_URL).hostname,
      action,
      strict: env.APP_ENV !== "development",
    });
  } catch (err) {
    console.warn(`[bot-check] siteverify failed (${err instanceof Error ? err.name : "unknown"})`);
    return false;
  }
}

/** Throws BotCheckFailedError unless the token passes. */
export async function enforceBotCheck(
  token: string | undefined | null,
  action: BotCheckAction,
): Promise<void> {
  if (!(await verifyBotCheck(token, action))) throw new BotCheckFailedError();
}
