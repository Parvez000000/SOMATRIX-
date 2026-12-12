/**
 * Visit flow rules for practitioners (Part 8). Pure, so the time limits and
 * the completion form are unit tested without a database (visitFlow.test.ts).
 *
 * The status changes themselves are START_VISIT and COMPLETE_VISIT in the one
 * transition table (transitions.ts); this module only adds the time limits
 * and the shape of the completion record.
 */
import { z } from "zod";

import { sanitizeText } from "@/lib/validation/text";

import type { PaymentMethod, PractitionerIssueKind, VisitOutcome } from "@/generated/prisma/enums";
import { istWallClockToUtc } from "@/lib/utils/time";

import { rupeesToPaise } from "./workflowInputs";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

export interface VisitTimingSettings {
  startVisitMinutesBefore: number;
  startVisitHoursAfter: number;
  completeVisitHoursAfter: number;
}

export interface TimeLimit {
  opensAt: Date;
  closesAt: Date;
}

export type TimeCheck = "OK" | "TOO_EARLY" | "TOO_LATE";

/** When the assigned practitioner may press "Start visit". */
export function startLimit(window: { start: Date; end: Date }, s: VisitTimingSettings): TimeLimit {
  return {
    opensAt: new Date(window.start.getTime() - s.startVisitMinutesBefore * MINUTE_MS),
    closesAt: new Date(window.end.getTime() + s.startVisitHoursAfter * HOUR_MS),
  };
}

/** When a started visit may be completed: from the start until the limit after the window. */
export function completeLimit(
  window: { end: Date },
  visitStartedAt: Date,
  s: VisitTimingSettings,
): TimeLimit {
  return {
    opensAt: visitStartedAt,
    closesAt: new Date(window.end.getTime() + s.completeVisitHoursAfter * HOUR_MS),
  };
}

export function checkTime(limit: TimeLimit, now: Date): TimeCheck {
  const t = now.getTime();
  if (t < limit.opensAt.getTime()) return "TOO_EARLY";
  if (t > limit.closesAt.getTime()) return "TOO_LATE";
  return "OK";
}

export const VISIT_FLOW_MESSAGES = {
  START_TOO_EARLY: "It is too early to start this visit.",
  START_TOO_LATE:
    "It is too late to start this visit. Raise an issue so the SOMATRIX team can follow up.",
  COMPLETE_TOO_EARLY: "This visit has not started yet.",
  COMPLETE_TOO_LATE:
    "It is too late to complete this visit here. Raise an issue so the SOMATRIX team can follow up.",
  NOT_APPROVED: "Choose a service you are approved for.",
  NO_LONGER_APPROVED:
    "You are no longer approved for this service. Raise an issue so the SOMATRIX team can help.",
} as const;

// ------------------------------------------------------------------ labels

export const OUTCOME_LABELS: Readonly<Record<VisitOutcome, string>> = Object.freeze({
  SERVICE_PROVIDED: "Service provided",
  NOT_SUITABLE_REFERRED: "Not suitable, referred onward",
  CUSTOMER_UNAVAILABLE: "Customer unavailable",
  OTHER: "Other",
});

/** Outcomes that need a short reason. */
export const REASON_REQUIRED: readonly VisitOutcome[] = ["NOT_SUITABLE_REFERRED", "OTHER"];

export const PAYMENT_METHOD_LABELS: Readonly<Record<PaymentMethod, string>> = Object.freeze({
  CASH: "Cash",
  UPI: "UPI",
  OTHER: "Other",
});

export const ISSUE_KIND_LABELS: Readonly<Record<PractitionerIssueKind, string>> = Object.freeze({
  CANNOT_ATTEND: "I cannot attend",
  ADDRESS_PROBLEM: "Problem with the address",
  SAFETY_CONCERN: "Safety concern",
});

export const SUITABILITY_STATEMENT =
  "I have checked that the requested service is suitable and within my verified scope";

// ------------------------------------------------------------------ inputs

/** Plain text: control characters removed, trimmed. */
export const plainText = (max: number, tooLong: string) =>
  z
    .string()
    .max(max * 4, { error: tooLong })
    .transform((s) => sanitizeText(s, { multiline: true }))
    .pipe(z.string().max(max, { error: tooLong }));

export const REASON_MAX = 500;
export const PAYMENT_NOTE_MAX = 100;
export const NO_PAYMENT_REASON_MAX = 200;
export const VISIT_NOTE_MAX = 1000;
export const ISSUE_NOTE_MAX = 1000;
/** Rs. 1,00,000. A sanity limit on a typed amount, not a price. */
export const MAX_PAYMENT_PAISE = 10_000_000;

export const startVisitSchema = z.strictObject({
  suitabilityConfirmed: z.literal("yes", {
    error: "Tick the box to confirm you have checked the service is suitable.",
  }),
});

export const completeVisitSchema = z.strictObject({
  outcome: z.enum(["SERVICE_PROVIDED", "NOT_SUITABLE_REFERRED", "CUSTOMER_UNAVAILABLE", "OTHER"], {
    error: "Choose what happened at the visit.",
  }),
  reason: plainText(REASON_MAX, `Keep the reason under ${REASON_MAX} characters.`)
    .optional()
    .default(""),
  deliveredServiceId: z.uuid({ error: "Choose the service you provided." }).optional(),
  paymentCollected: z.enum(["yes", "no"], { error: "Say whether a payment was collected." }),
  amountRupees: z
    .string()
    .max(20)
    .regex(/^[\d,. ]*$/, { error: "Enter the amount in rupees, like 1200." })
    .optional(),
  method: z.enum(["CASH", "UPI", "OTHER"]).optional(),
  /** India time, from <input type="datetime-local">: YYYY-MM-DDTHH:MM. */
  collectedAt: z
    .string()
    .max(20)
    .regex(/^[\dT:-]*$/, { error: "Use the date and time picker." })
    .optional(),
  paymentNote: plainText(PAYMENT_NOTE_MAX, `Keep the note under ${PAYMENT_NOTE_MAX} characters.`)
    .optional()
    .default(""),
  noPaymentReason: plainText(
    NO_PAYMENT_REASON_MAX,
    `Keep the reason under ${NO_PAYMENT_REASON_MAX} characters.`,
  )
    .optional()
    .default(""),
  visitNote: plainText(VISIT_NOTE_MAX, `Keep the note under ${VISIT_NOTE_MAX} characters.`)
    .optional()
    .default(""),
});

export type CompleteVisitInput = z.output<typeof completeVisitSchema>;

export type PaymentRecord =
  | {
      collected: true;
      amountPaise: number;
      method: PaymentMethod;
      collectedAt: Date;
      note: string | null;
    }
  | { collected: false; reason: string };

export interface CompletionPlan {
  outcome: VisitOutcome;
  reason: string | null;
  deliveredServiceId: string | null;
  payment: PaymentRecord;
  visitNote: string | null;
}

export type CompletionResult =
  { ok: true; plan: CompletionPlan } | { ok: false; errors: { field: string; message: string }[] };

const LOCAL_DATETIME = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d)$/;

/** "YYYY-MM-DDTHH:MM" in India time to a UTC Date, or null. */
export function parseIstDateTime(text: string): Date | null {
  const m = LOCAL_DATETIME.exec(text.trim());
  if (!m || Number.isNaN(Date.parse(`${m[1]}T00:00:00Z`))) return null;
  return istWallClockToUtc(m[1]!, Number(m[2]) * 60 + Number(m[3]));
}

/**
 * Checks the cross-field rules of the completion form: a reason where the
 * outcome needs one, the delivered service for "service provided" (and only
 * a service the practitioner is approved for), and a payment record that is
 * either a collected payment or "no payment collected" with a reason. The
 * payment time must be after the visit started and not in the future.
 */
export function planCompletion(
  input: CompleteVisitInput,
  ctx: {
    approvedServiceIds: readonly string[];
    visitStartedAt: Date;
    now: Date;
    visitNotesEnabled: boolean;
  },
): CompletionResult {
  const errors: { field: string; message: string }[] = [];

  if (REASON_REQUIRED.includes(input.outcome) && input.reason.length < 3) {
    errors.push({ field: "reason", message: "Give a short reason." });
  }

  let deliveredServiceId: string | null = null;
  if (input.outcome === "SERVICE_PROVIDED") {
    if (!input.deliveredServiceId) {
      errors.push({ field: "deliveredServiceId", message: "Choose the service you provided." });
    } else if (!ctx.approvedServiceIds.includes(input.deliveredServiceId)) {
      errors.push({ field: "deliveredServiceId", message: VISIT_FLOW_MESSAGES.NOT_APPROVED });
    } else {
      deliveredServiceId = input.deliveredServiceId;
    }
  } else if (input.deliveredServiceId) {
    errors.push({
      field: "deliveredServiceId",
      message: 'Only choose a service when the outcome is "Service provided".',
    });
  }

  let payment: PaymentRecord | null = null;
  if (input.paymentCollected === "yes") {
    const amountPaise = input.amountRupees ? rupeesToPaise(input.amountRupees) : null;
    if (amountPaise === null) {
      errors.push({
        field: "amountRupees",
        message: "Enter the amount in rupees, for example 1200.",
      });
    } else if (amountPaise > MAX_PAYMENT_PAISE) {
      errors.push({ field: "amountRupees", message: "This amount looks too high. Check it." });
    }
    if (!input.method) errors.push({ field: "method", message: "Choose how they paid." });
    const at = input.collectedAt ? parseIstDateTime(input.collectedAt) : null;
    if (!at) {
      errors.push({ field: "collectedAt", message: "Enter when the payment was made." });
    } else if (at.getTime() > ctx.now.getTime() + 5 * MINUTE_MS) {
      errors.push({ field: "collectedAt", message: "The payment time is in the future." });
    } else if (at.getTime() < ctx.visitStartedAt.getTime() - 5 * MINUTE_MS) {
      errors.push({
        field: "collectedAt",
        message: "The payment time is before the visit started.",
      });
    }
    if (input.noPaymentReason) {
      errors.push({
        field: "noPaymentReason",
        message: "Leave the no-payment reason empty when a payment was collected.",
      });
    }
    if (amountPaise !== null && amountPaise <= MAX_PAYMENT_PAISE && input.method && at) {
      payment = {
        collected: true,
        amountPaise,
        method: input.method,
        collectedAt: at,
        note: input.paymentNote || null,
      };
    }
  } else {
    if (input.noPaymentReason.length < 3) {
      errors.push({ field: "noPaymentReason", message: "Say why no payment was collected." });
    }
    if (input.amountRupees || input.method || input.paymentNote) {
      errors.push({
        field: "amountRupees",
        message: "Leave the payment details empty when no payment was collected.",
      });
    }
    payment = { collected: false, reason: input.noPaymentReason };
  }

  if (input.visitNote && !ctx.visitNotesEnabled) {
    errors.push({ field: "visitNote", message: "Visit notes are not available." });
  }

  if (errors.length > 0 || !payment) return { ok: false, errors };
  return {
    ok: true,
    plan: {
      outcome: input.outcome,
      reason: input.reason || null,
      deliveredServiceId,
      payment,
      visitNote: ctx.visitNotesEnabled && input.visitNote ? input.visitNote : null,
    },
  };
}

/**
 * The "Open in maps" link: a plain maps search for the address, built on the
 * server. No map is embedded and nothing is sent anywhere until the
 * practitioner taps it.
 */
export function mapsSearchUrl(parts: {
  addressLine: string;
  locality: string;
  pinCode: string;
}): string {
  const query = [parts.addressLine.replace(/\s+/g, " ").trim(), parts.locality, parts.pinCode]
    .filter(Boolean)
    .join(", ");
  const url = new URL("https://www.google.com/maps/search/");
  url.searchParams.set("api", "1");
  url.searchParams.set("query", query);
  return url.toString();
}
