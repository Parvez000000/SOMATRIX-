/** Request facts for audit entries, read from headers (set by src/proxy.ts). */
import "server-only";

import { randomUUID } from "node:crypto";

import { headers } from "next/headers";

import { env } from "@/lib/env";
import { hashIp } from "@/lib/security/ipHash";
import type { RequestContext } from "@/server/requestContext";

import { REQUEST_ID_HEADER } from "./gate";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function getRequestContext(): Promise<RequestContext> {
  const h = await headers();
  const forwarded = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = forwarded || h.get("x-real-ip") || null;
  const rid = h.get(REQUEST_ID_HEADER);
  return {
    ipHash: hashIp(ip, env.SESSION_SECRET),
    requestId: rid && UUID.test(rid) ? rid : randomUUID(),
  };
}
