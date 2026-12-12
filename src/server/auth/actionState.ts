/**
 * Turning errors into safe form state for server actions. Users see plain
 * messages and a request id; details never leave the server, and the server
 * log line carries only the error name and request id (no personal data).
 */
import "server-only";

import { unstable_rethrow } from "next/navigation";

import { BotCheckFailedError } from "@/lib/providers/botCheck";
import { StorageNotConfiguredError } from "@/lib/providers/storage";
import {
  ExcludedServiceError,
  NotFoundError,
  OutOfCoverageError,
  ValidationError,
  WorkflowError,
} from "@/server/errors";
import { ChangeNotAllowedError, TooManyOpenRequestsError } from "@/server/repositories/bookings";
import { FreshTotpError } from "@/server/repositories/mfa";
import { AlreadyApprovedError, PractitionerStatusError } from "@/server/repositories/practitioners";
import { LastAdminError } from "@/server/repositories/staff";
import type { RequestContext } from "@/server/requestContext";
import { RateLimitedError } from "@/server/security/rateLimit";

import type { FormState } from "./formState";

/** Shown when a pin code is outside the confirmed coverage list. Never promise a visit there. */
export const OUT_OF_COVERAGE_MESSAGE =
  "We do not cover this area yet. We only accept requests where we can send a verified practitioner.";

export function errorToFormState(err: unknown, ctx: RequestContext): FormState {
  unstable_rethrow(err);
  if (err instanceof ValidationError) {
    return { status: "error", message: err.message, fieldErrors: err.fieldErrors };
  }
  if (err instanceof WorkflowError) {
    const message = err.details.length ? `${err.message} ${err.details.join(" ")}` : err.message;
    return { status: "error", message };
  }
  if (err instanceof FreshTotpError) {
    return { status: "error", message: err.message, fieldErrors: { totpCode: [err.message] } };
  }
  if (err instanceof OutOfCoverageError) {
    return {
      status: "error",
      message: OUT_OF_COVERAGE_MESSAGE,
      fieldErrors: { pinCode: [OUT_OF_COVERAGE_MESSAGE] },
    };
  }
  if (
    err instanceof RateLimitedError ||
    err instanceof TooManyOpenRequestsError ||
    err instanceof ChangeNotAllowedError ||
    err instanceof BotCheckFailedError ||
    err instanceof LastAdminError ||
    err instanceof ExcludedServiceError ||
    err instanceof AlreadyApprovedError ||
    err instanceof PractitionerStatusError ||
    err instanceof StorageNotConfiguredError
  ) {
    return { status: "error", message: err.message };
  }
  if (err instanceof NotFoundError) return { status: "error", message: "Not found." };
  const name = err instanceof Error ? err.name : "unknown";
  if (name !== "ForbiddenError") console.error(`[action] ${name} request=${ctx.requestId ?? "-"}`);
  return {
    status: "error",
    message: "Something went wrong. Please try again.",
    requestId: ctx.requestId ?? undefined,
  };
}

export { echoFields, formToObject } from "./formData";
