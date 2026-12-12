/**
 * Client IP from the ONE header the hosting proxy is trusted to set
 * (TRUSTED_IP_HEADER, Part 11). Any other forwarding header a client sends is
 * ignored, so a caller cannot pick their own rate-limit key by sending
 * `X-Forwarded-For: <random>`. Pure, so it is unit tested.
 */
import { isIP } from "node:net";

export type TrustedIpHeader =
  | "none"
  | "x-forwarded-for"
  | "x-real-ip"
  | "cf-connecting-ip"
  | "true-client-ip"
  | "fly-client-ip";

export interface ClientIpConfig {
  header: TrustedIpHeader;
  /** For x-forwarded-for: how many trusted proxies append an entry. */
  hops: number;
}

interface HeaderSource {
  get(name: string): string | null;
}

function normalise(raw: string | undefined): string | null {
  if (!raw) return null;
  let v = raw.trim();
  // "[2001:db8::1]:443" or "203.0.113.5:443" from some proxies.
  const bracket = /^\[([^\]]+)\](?::\d+)?$/.exec(v);
  if (bracket?.[1]) v = bracket[1];
  else if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(v)) v = v.slice(0, v.lastIndexOf(":"));
  return isIP(v) ? v.toLowerCase() : null;
}

export function clientIpFrom(headers: HeaderSource, config: ClientIpConfig): string | null {
  if (config.header === "none") return null;
  const value = headers.get(config.header);
  if (!value || value.length > 1024) return null;
  if (config.header !== "x-forwarded-for") return normalise(value);
  // Each proxy appends the address it received the request from, so the
  // trustworthy entry is `hops` places from the right. Entries further left
  // were written by the client and are ignored.
  const parts = value.split(",");
  const index = parts.length - Math.max(1, config.hops);
  if (index < 0) return null;
  return normalise(parts[index]);
}
