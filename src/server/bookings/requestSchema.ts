/**
 * Validation for a visit request (CLAUDE.md "Booking flow", Part 6). Pure, so
 * it is unit tested. The server is the only place these rules are enforced;
 * the browser only mirrors them for convenience.
 *
 * The form has three steps. Each step is validated on its own as the
 * customer moves forward, and the whole request is validated again on submit.
 */
import { z } from "zod";

import { addDays, daysBetween, istDateString } from "@/lib/utils/time";
import { indianMobile, pinCode } from "@/lib/validation/common";
import {
  optionalPersonName,
  optionalPlain,
  personName,
  placeName,
  requiredPlain,
} from "@/lib/validation/text";

export const MAX_DAYS_AHEAD = 60;
export const CONCERN_TEXT_MAX = 500;
export const CONDITION_TEXT_MAX = 300;
export const ACCESSIBILITY_TEXT_MAX = 300;
export const ACCESS_INSTRUCTIONS_MAX = 300;
export const ADDRESS_MAX = 300;
export const LOCALITY_MAX = 80;
export const LANDMARK_MAX = 120;
export const NAME_MAX = 80;

export const TIME_SLOTS = ["MORNING", "AFTERNOON", "EVENING"] as const;
export const AGE_BANDS = ["UNDER_18", "AGE_18_59", "AGE_60_PLUS"] as const;

/** First and last dates a customer may ask for (Delhi calendar). */
export function preferredDateRange(now: Date): { min: string; max: string } {
  const min = istDateString(now);
  return { min, max: addDays(min, MAX_DAYS_AHEAD) };
}

const preferredDate = z.iso.date({ error: "Please choose a date." });

/** Adds an issue unless the date is today up to MAX_DAYS_AHEAD days ahead (Delhi time). */
export function checkPreferredDate(date: string, now: Date, ctx: z.RefinementCtx, path: string) {
  const ahead = daysBetween(istDateString(now), date);
  if (ahead < 0 || ahead > MAX_DAYS_AHEAD) {
    ctx.addIssue({
      code: "custom",
      path: [path],
      message: `Please choose a date from today up to ${MAX_DAYS_AHEAD} days ahead.`,
    });
  }
}

// ------------------------------------------------------------------ fields per step

const step1Shape = {
  /** Omit both for "Not sure, help me choose". */
  serviceId: z.uuid().optional(),
  concernId: z.uuid().optional(),
};

const step2Shape = {
  addressLine: requiredPlain(ADDRESS_MAX, "Your full address"),
  locality: placeName(LOCALITY_MAX, "Locality"),
  pinCode,
  landmark: optionalPlain(LANDMARK_MAX),
  accessInstructions: optionalPlain(ACCESS_INSTRUCTIONS_MAX, { multiline: true }),
  preferredDate,
  preferredTimeSlot: z.enum(TIME_SLOTS, { error: "Please choose a time of day." }),
  timeFlexible: z.boolean().default(false),
};

const step3Shape = {
  contactName: personName(NAME_MAX, "Your name"),
  contactMobile: indianMobile,
  bookingFor: z.enum(["SELF", "SOMEONE_ELSE"], { error: "Please tell us who the visit is for." }),
  patientName: optionalPersonName(NAME_MAX),
  patientAgeBand: z.enum(AGE_BANDS, { error: "Please choose an age group." }),
  guardianDeclaration: z.boolean().default(false),
  concernText: optionalPlain(CONCERN_TEXT_MAX, { multiline: true }),
  existingCondition: optionalPlain(CONDITION_TEXT_MAX, { multiline: true }),
  accessibilityNeeds: optionalPlain(ACCESSIBILITY_TEXT_MAX, { multiline: true }),
  contactConsent: z.literal(true, { error: "Please agree so our team can contact you." }),
  emergencyAcknowledged: z.literal(true, {
    error: "Please confirm you understand SOMATRIX is not an emergency service.",
  }),
  /** Optional. If left unticked, the representative asks on the call and records it. */
  practitionerShareConsent: z.boolean().default(false),
};

type Step3 = z.output<z.ZodObject<typeof step3Shape>>;

function refineStep3(v: Step3, ctx: z.RefinementCtx) {
  if (v.bookingFor === "SOMEONE_ELSE" && !v.patientName) {
    ctx.addIssue({
      code: "custom",
      path: ["patientName"],
      message: "Please enter the name of the person the visit is for.",
    });
  }
  if (v.patientAgeBand === "UNDER_18" && !v.guardianDeclaration) {
    ctx.addIssue({
      code: "custom",
      path: ["guardianDeclaration"],
      message: "Please confirm you are the parent or guardian and will be present at the visit.",
    });
  }
}

export const step1Schema = z.strictObject(step1Shape).superRefine((v, ctx) => {
  if (v.serviceId && v.concernId) {
    ctx.addIssue({ code: "custom", path: ["need"], message: "Please choose only one option." });
  }
});

export function step2Schema(now: Date) {
  return z.strictObject(step2Shape).superRefine((v, ctx) => {
    checkPreferredDate(v.preferredDate, now, ctx, "preferredDate");
  });
}

export const step3Schema = z.strictObject(step3Shape).superRefine(refineStep3);

/** The whole request, as the booking service receives it. */
export function bookingRequestSchema(now: Date) {
  return z.strictObject({ ...step1Shape, ...step2Shape, ...step3Shape }).superRefine((v, ctx) => {
    if (v.serviceId && v.concernId) {
      ctx.addIssue({ code: "custom", path: ["need"], message: "Please choose only one option." });
    }
    checkPreferredDate(v.preferredDate, now, ctx, "preferredDate");
    refineStep3(v, ctx);
    // At least one of service, concern or a short description.
    if (!v.serviceId && !v.concernId && !v.concernText) {
      ctx.addIssue({
        code: "custom",
        path: ["concernText"],
        message:
          "You chose “Not sure”. Please tell us in a few words what you need help with, so the right person calls you.",
      });
    }
  });
}

export type BookingRequestInput = z.input<ReturnType<typeof bookingRequestSchema>>;
export type BookingRequest = z.output<ReturnType<typeof bookingRequestSchema>>;

// ------------------------------------------------------------------ change requests

export function changeRequestSchema(now: Date) {
  return z
    .discriminatedUnion("type", [
      z.strictObject({ type: z.literal("CANCEL") }),
      z.strictObject({
        type: z.literal("RESCHEDULE"),
        newDate: preferredDate,
        newTimeSlot: z.enum(TIME_SLOTS, { error: "Please choose a time of day." }),
      }),
    ])
    .superRefine((v, ctx) => {
      if (v.type === "RESCHEDULE") checkPreferredDate(v.newDate, now, ctx, "newDate");
    });
}

export type ChangeRequestInput = z.output<ReturnType<typeof changeRequestSchema>>;
