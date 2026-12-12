/** Request facts for audit entries, read from headers (set by src/proxy.ts). */
import "server-only";

import { randomUUID } from "node:crypto";

import { headers } from "next/headers";

import { env } from "@/lib/env";
import { clientIpFrom } from "@/lib/security/clientIp";
import { hashIp } from "@/lib/security/ipHash";
import type { RequestContext } from "@/server/requestContext";

import { REQUEST_ID_HEADER } from "./gate";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function getRequestContext(): Promise<RequestContext> {
  const h = await headers();
  // Only the header the host is configured to set (Part 11); never a client's own.
  const ip = clientIpFrom(h, { header: env.TRUSTED_IP_HEADER, hops: env.TRUSTED_PROXY_HOPS });
  const rid = h.get(REQUEST_ID_HEADER);
  return {
    ipHash: hashIp(ip, env.SESSION_SECRET),
    requestId: rid && UUID.test(rid) ? rid : randomUUID(),
  };
}
