/**
 * The /book form sends plain strings. These helpers turn them into the
 * objects the strict schemas in ./requestSchema.ts check. Pure, so the
 * mapping is unit tested.
 */
export const STEP1_FIELDS = ["need"] as const;
export const STEP2_FIELDS = [
  "addressLine",
  "locality",
  "pinCode",
  "landmark",
  "accessInstructions",
  "preferredDate",
  "preferredTimeSlot",
  "timeFlexible",
] as const;
export const STEP3_FIELDS = [
  "contactName",
  "contactMobile",
  "bookingFor",
  "patientName",
  "patientAgeBand",
  "guardianDeclaration",
  "concernText",
  "existingCondition",
  "accessibilityNeeds",
  "contactConsent",
  "emergencyAcknowledged",
  "practitionerShareConsent",
] as const;
export const FORM_VALUE_FIELDS = [...STEP1_FIELDS, ...STEP2_FIELDS, ...STEP3_FIELDS] as const;
/**
 * Navigation fields, the bot check token (Turnstile, Part 11) and, for a
 * follow-up request, the earlier booking's id (Part 9; re-checked on submit).
 */
export const FORM_CONTROL_FIELDS = ["step", "intent", "botCheckToken", "followUpOf"] as const;
export const ALL_FORM_FIELDS = [...FORM_VALUE_FIELDS, ...FORM_CONTROL_FIELDS] as const;

export type FormValues = Partial<Record<(typeof FORM_VALUE_FIELDS)[number], string>>;

const CHECKBOXES = new Set<string>([
  "timeFlexible",
  "guardianDeclaration",
  "contactConsent",
  "emergencyAcknowledged",
  "practitionerShareConsent",
]);

export const NOT_SURE = "not_sure";

/** "service:<uuid>", "concern:<uuid>" or "not_sure". Anything else is unknown. */
export function parseNeed(
  need: string | undefined,
): { serviceId?: string; concernId?: string } | "missing" | "invalid" {
  if (!need) return "missing";
  if (need === NOT_SURE) return {};
  const m = /^(service|concern):([0-9a-f-]{36})$/i.exec(need);
  if (!m) return "invalid";
  return m[1] === "service" ? { serviceId: m[2] } : { concernId: m[2] };
}

function pick(values: FormValues, keys: readonly string[]): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (const key of keys) {
    const raw = values[key as keyof FormValues];
    if (CHECKBOXES.has(key)) out[key] = raw === "on" || raw === "true";
    else if (raw !== undefined) out[key] = raw;
  }
  return out;
}

export function toStep2Input(values: FormValues) {
  return pick(values, STEP2_FIELDS);
}

export function toStep3Input(values: FormValues) {
  const out = pick(values, STEP3_FIELDS);
  // The name of "someone else" only counts when the visit is for someone else.
  if (out.bookingFor !== "SOMEONE_ELSE") delete out.patientName;
  // The guardian declaration only counts for under-18s.
  if (out.patientAgeBand !== "UNDER_18") out.guardianDeclaration = false;
  return out;
}

/** The whole request for the booking service, or null when step 1 is missing or malformed. */
export function toBookingRequestInput(values: FormValues): Record<string, unknown> | null {
  const need = parseNeed(values.need);
  if (typeof need === "string") return null;
  return { ...need, ...toStep2Input(values), ...toStep3Input(values) };
}

/** Keep only known form fields, each cut to a safe length, to put back in the form. */
export function cleanFormValues(input: Record<string, string>): FormValues {
  const out: FormValues = {};
  for (const key of FORM_VALUE_FIELDS) {
    const v = input[key];
    if (typeof v === "string") out[key] = v.slice(0, 600);
  }
  return out;
}
