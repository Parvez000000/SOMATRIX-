/** Keyed hash of a client IP for audit and consent records (never the raw IP). */
import { createHmac } from "node:crypto";

export function hashIp(ip: string | null | undefined, key: string): string | null {
  if (!ip) return null;
  return createHmac("sha256", key).update(`ip:${ip}`, "utf8").digest("hex").slice(0, 32);
}
