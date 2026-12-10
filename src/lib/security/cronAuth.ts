/**
 * Scheduled-job authentication. The scheduler sends
 * `Authorization: Bearer <CRON_SECRET>`. Compared in constant time: both
 * sides are hashed to a fixed length first, so neither the content nor the
 * length of the secret leaks through timing.
 */
import { createHash, timingSafeEqual } from "node:crypto";

const digest = (v: string) => createHash("sha256").update(v, "utf8").digest();

export function cronAuthorized(authorization: string | null, secret: string | undefined): boolean {
  if (!secret || secret.length < 32) return false;
  if (!authorization || authorization.length > 1024) return false;
  const match = /^Bearer (.+)$/.exec(authorization);
  const given = match?.[1] ?? "";
  // Always run the comparison, even for a malformed header.
  const ok = timingSafeEqual(digest(given), digest(secret));
  return ok && match !== null;
}
