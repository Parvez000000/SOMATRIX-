/**
 * POST /api/coverage-check  { "pinCode": "110001" }
 * Answers only whether the pin code is covered, plus the locality name.
 * CSRF (same origin, Host = APP_URL, custom header) -> rate limited ->
 * strict validation -> read.
 */
import { NextResponse } from "next/server";
import { z } from "zod";

import { getRequestContext } from "@/server/auth/context";
import { assertTrustedRouteRequest } from "@/server/auth/csrf";
import { ValidationError } from "@/server/errors";
import { readLimitedText } from "@/server/http/body";
import { checkCoverage } from "@/server/repositories/coverage";
import { RateLimitedError, enforceRateLimit } from "@/server/security/rateLimit";

const bodySchema = z.strictObject({ pinCode: z.string().max(12) });

const NO_STORE = { "Cache-Control": "no-store" };

function reply(body: object, status: number, requestId: string | null) {
  return NextResponse.json(body, {
    status,
    headers: { ...NO_STORE, ...(requestId ? { "x-request-id": requestId } : {}) },
  });
}

export async function POST(request: Request) {
  const ctx = await getRequestContext();
  if (!assertTrustedRouteRequest(request)) return reply({ error: "forbidden" }, 403, ctx.requestId);
  try {
    await enforceRateLimit("coverageCheck", ctx.ipHash);
    const text = await readLimitedText(request, 200).catch(() => {
      throw new ValidationError(new z.ZodError([]));
    });
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new ValidationError(new z.ZodError([]));
    }
    const parsed = bodySchema.safeParse(json);
    if (!parsed.success) throw new ValidationError(parsed.error);
    const result = await checkCoverage(parsed.data.pinCode);
    return reply({ covered: result.covered, locality: result.locality }, 200, ctx.requestId);
  } catch (err) {
    if (err instanceof ValidationError) {
      return reply({ error: "invalid", message: "Enter a 6-digit pin code." }, 400, ctx.requestId);
    }
    if (err instanceof RateLimitedError) {
      return NextResponse.json(
        { error: "rate_limited", message: err.message },
        {
          status: 429,
          headers: {
            ...NO_STORE,
            "Retry-After": String(err.retryAfterSeconds),
            ...(ctx.requestId ? { "x-request-id": ctx.requestId } : {}),
          },
        },
      );
    }
    console.error(
      `[coverage-check] ${err instanceof Error ? err.name : "unknown"} request=${ctx.requestId ?? "-"}`,
    );
    return reply({ error: "server", requestId: ctx.requestId }, 500, ctx.requestId);
  }
}
