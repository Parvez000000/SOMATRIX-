/** Domain errors. Messages are safe to show to users (no personal data). */
import type { z } from "zod";

export { ForbiddenError } from "@/server/authz/actor";
export { ExcludedServiceError } from "@/server/services/serviceGuard";

export class NotFoundError extends Error {
  readonly code = "NOT_FOUND";
  constructor() {
    super("Not found.");
    this.name = "NotFoundError";
  }
}

export class ValidationError extends Error {
  readonly code = "VALIDATION";
  /** Field path -> plain-language messages. Never includes submitted values. */
  readonly fieldErrors: Record<string, string[]>;
  constructor(error: z.ZodError) {
    super("Some details need fixing.");
    this.name = "ValidationError";
    const out: Record<string, string[]> = {};
    for (const issue of error.issues) {
      const key = issue.path.join(".") || "_";
      (out[key] ??= []).push(issue.message);
    }
    this.fieldErrors = out;
  }
}

export class OutOfCoverageError extends Error {
  readonly code = "OUT_OF_COVERAGE";
  constructor() {
    super("We do not cover this area yet.");
    this.name = "OutOfCoverageError";
  }
}

/** Parse with a strict schema, throwing ValidationError on failure. */
export function parseInput<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (!result.success) throw new ValidationError(result.error);
  return result.data;
}

/**
 * A rule stopped a staff action (for example a workflow guard). The message
 * is written for staff and is safe to show: it never holds personal data.
 */
export class WorkflowError extends Error {
  readonly code = "WORKFLOW";
  readonly details: string[];
  constructor(message: string, details: string[] = []) {
    super(message);
    this.name = "WorkflowError";
    this.details = details;
  }
}
