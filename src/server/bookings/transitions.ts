/**
 * The booking status workflow (CLAUDE.md "Booking flow"). This is the ONE
 * transition table: a status change that is not listed here is rejected.
 * Pure, so every edge and guard is unit tested (transitions.test.ts).
 *
 * The booking operations repository (src/server/repositories/bookingOps.ts)
 * locks the booking row, asks `checkStatusChange` and only then writes. The
 * staff panel shows only the actions `availableActions` returns, but the
 * server never relies on that.
 */
import type { BookingStatus, CancelReason } from "@/generated/prisma/enums";

/** Statuses a booking never leaves. */
export const FINAL_STATUSES: readonly BookingStatus[] = ["COMPLETED", "CANCELLED"];

export function isFinal(status: BookingStatus): boolean {
  return FINAL_STATUSES.includes(status);
}

/** Actions that move a booking from one status to another. */
export type StatusAction =
  | "CLAIM"
  | "MARK_AVAILABILITY_CHECKED"
  | "ASSIGN"
  | "REASSIGN"
  | "CONFIRM"
  | "START_VISIT"
  | "COMPLETE_VISIT"
  | "MARK_RESCHEDULED"
  | "PROPOSE_NEW_TIME"
  | "CANCEL";

export interface Transition {
  action: StatusAction;
  from: BookingStatus;
  to: BookingStatus;
}

const NON_FINAL: readonly BookingStatus[] = [
  "REQUEST_RECEIVED",
  "AWAITING_CUSTOMER_CALL",
  "AVAILABILITY_CHECKED",
  "PRACTITIONER_ASSIGNED",
  "CONFIRMED",
  "VISIT_IN_PROGRESS",
  "RESCHEDULED",
];

/** RESCHEDULED is reachable from these (CLAUDE.md). */
export const RESCHEDULABLE: readonly BookingStatus[] = [
  "AVAILABILITY_CHECKED",
  "PRACTITIONER_ASSIGNED",
  "CONFIRMED",
];

/** THE transition table. Nothing else may change a booking's status. */
export const TRANSITIONS: readonly Transition[] = Object.freeze([
  { action: "CLAIM", from: "REQUEST_RECEIVED", to: "AWAITING_CUSTOMER_CALL" },
  {
    action: "MARK_AVAILABILITY_CHECKED",
    from: "AWAITING_CUSTOMER_CALL",
    to: "AVAILABILITY_CHECKED",
  },
  { action: "ASSIGN", from: "AVAILABILITY_CHECKED", to: "PRACTITIONER_ASSIGNED" },
  // Re-assigning (or changing the window) returns to PRACTITIONER_ASSIGNED and needs acceptance again.
  { action: "REASSIGN", from: "PRACTITIONER_ASSIGNED", to: "PRACTITIONER_ASSIGNED" },
  { action: "REASSIGN", from: "CONFIRMED", to: "PRACTITIONER_ASSIGNED" },
  { action: "CONFIRM", from: "PRACTITIONER_ASSIGNED", to: "CONFIRMED" },
  // Part 8 (practitioner portal) uses these two.
  { action: "START_VISIT", from: "CONFIRMED", to: "VISIT_IN_PROGRESS" },
  { action: "COMPLETE_VISIT", from: "VISIT_IN_PROGRESS", to: "COMPLETED" },
  ...RESCHEDULABLE.map((from): Transition => ({
    action: "MARK_RESCHEDULED",
    from,
    to: "RESCHEDULED",
  })),
  { action: "PROPOSE_NEW_TIME", from: "RESCHEDULED", to: "AVAILABILITY_CHECKED" },
  ...NON_FINAL.map((from): Transition => ({ action: "CANCEL", from, to: "CANCELLED" })),
]);

export function findTransition(action: StatusAction, from: BookingStatus): Transition | null {
  return TRANSITIONS.find((t) => t.action === action && t.from === from) ?? null;
}

/** True when (from -> to) is an edge of the table, by any action. */
export function isAllowedTransition(from: BookingStatus, to: BookingStatus): boolean {
  return TRANSITIONS.some((t) => t.from === from && t.to === to);
}

// ------------------------------------------------------------------ actions without a status change

/** Workflow actions that change details but not the status. */
export type DetailAction =
  "LOG_COMMUNICATION" | "SET_SERVICE" | "RECORD_CONSENT" | "SET_FEE" | "RECORD_ACCEPTANCE";

/** Where each detail action is allowed. */
export const DETAIL_ACTION_STATUSES: Readonly<Record<DetailAction, readonly BookingStatus[]>> =
  Object.freeze({
    LOG_COMMUNICATION: [...NON_FINAL, "COMPLETED", "CANCELLED"],
    SET_SERVICE: [
      "REQUEST_RECEIVED",
      "AWAITING_CUSTOMER_CALL",
      "AVAILABILITY_CHECKED",
      "RESCHEDULED",
    ],
    RECORD_CONSENT: [
      "REQUEST_RECEIVED",
      "AWAITING_CUSTOMER_CALL",
      "AVAILABILITY_CHECKED",
      "PRACTITIONER_ASSIGNED",
      "RESCHEDULED",
    ],
    SET_FEE: [
      "AWAITING_CUSTOMER_CALL",
      "AVAILABILITY_CHECKED",
      "PRACTITIONER_ASSIGNED",
      "RESCHEDULED",
    ],
    RECORD_ACCEPTANCE: ["PRACTITIONER_ASSIGNED"],
  });

export type WorkflowAction = StatusAction | DetailAction;

// ------------------------------------------------------------------ guards

/** The facts guards look at. Loaded from the locked booking row. */
export interface GuardFacts {
  status: BookingStatus;
  serviceId: string | null;
  /** The booking's pin code is in active coverage now. */
  pinCovered: boolean;
  practitionerShareConsentAt: Date | null;
  assignedPractitionerId: string | null;
  quotedFeePaise: number | null;
  arrivalWindowStart: Date | null;
  arrivalWindowEnd: Date | null;
  customerAcceptedAt: Date | null;
  customerAcceptedPractitionerId: string | null;
}

export const GUARD_MESSAGES = {
  WRONG_STATUS: "This step is not possible at the booking's current status.",
  NO_SERVICE: "Set the service first.",
  PIN_NOT_COVERED: "This pin code is not in the active coverage list.",
  NO_SHARING_CONSENT: "Record the customer's consent to share details with the practitioner first.",
  CONSENT_ALREADY_RECORDED: "The customer's consent is already recorded.",
  NO_PRACTITIONER: "Assign a practitioner first.",
  NO_FEE: "Set the quoted fee first.",
  NO_WINDOW: "Set the arrival window first.",
  NO_ACCEPTANCE:
    "Record that the customer accepted this practitioner, the fee and the arrival window first.",
  ALREADY_ACCEPTED: "The customer's acceptance is already recorded for this practitioner.",
} as const;

export type GuardCode = keyof typeof GUARD_MESSAGES;

function acceptanceValid(f: GuardFacts): boolean {
  return (
    f.customerAcceptedAt !== null &&
    f.assignedPractitionerId !== null &&
    f.customerAcceptedPractitionerId === f.assignedPractitionerId
  );
}

/**
 * Every reason the action cannot run now (empty = allowed). Eligibility of
 * the practitioner is checked separately (src/server/practitioners/eligibility.ts).
 */
export function guardFailures(action: WorkflowAction, f: GuardFacts): GuardCode[] {
  const out: GuardCode[] = [];
  if (isDetailAction(action)) {
    if (!DETAIL_ACTION_STATUSES[action].includes(f.status)) return ["WRONG_STATUS"];
  } else if (!findTransition(action, f.status)) {
    return ["WRONG_STATUS"];
  }
  switch (action) {
    case "MARK_AVAILABILITY_CHECKED":
    case "PROPOSE_NEW_TIME":
      if (!f.serviceId) out.push("NO_SERVICE");
      if (!f.pinCovered) out.push("PIN_NOT_COVERED");
      break;
    case "ASSIGN":
    case "REASSIGN":
      if (!f.serviceId) out.push("NO_SERVICE");
      if (!f.practitionerShareConsentAt) out.push("NO_SHARING_CONSENT");
      break;
    case "RECORD_CONSENT":
      if (f.practitionerShareConsentAt) out.push("CONSENT_ALREADY_RECORDED");
      break;
    case "RECORD_ACCEPTANCE":
      if (!f.assignedPractitionerId) out.push("NO_PRACTITIONER");
      if (f.quotedFeePaise === null || f.quotedFeePaise <= 0) out.push("NO_FEE");
      if (!f.arrivalWindowStart || !f.arrivalWindowEnd) out.push("NO_WINDOW");
      if (acceptanceValid(f)) out.push("ALREADY_ACCEPTED");
      break;
    case "CONFIRM":
      // CLAUDE.md guards for CONFIRMED.
      if (!f.assignedPractitionerId) out.push("NO_PRACTITIONER");
      if (!f.practitionerShareConsentAt) out.push("NO_SHARING_CONSENT");
      if (f.quotedFeePaise === null || f.quotedFeePaise <= 0) out.push("NO_FEE");
      if (!f.arrivalWindowStart || !f.arrivalWindowEnd) out.push("NO_WINDOW");
      if (!acceptanceValid(f)) out.push("NO_ACCEPTANCE");
      break;
    case "START_VISIT":
      // Part 8. Time limits and the practitioner checks are in visitFlow.ts and visits.ts.
      if (!f.assignedPractitionerId) out.push("NO_PRACTITIONER");
      if (!f.practitionerShareConsentAt) out.push("NO_SHARING_CONSENT");
      if (!f.arrivalWindowStart || !f.arrivalWindowEnd) out.push("NO_WINDOW");
      break;
    case "COMPLETE_VISIT":
      if (!f.assignedPractitionerId) out.push("NO_PRACTITIONER");
      break;
    default:
      break;
  }
  return out;
}

const DETAIL_ACTIONS = Object.keys(DETAIL_ACTION_STATUSES) as DetailAction[];

export function isDetailAction(a: WorkflowAction): a is DetailAction {
  return (DETAIL_ACTIONS as string[]).includes(a);
}

/** Staff-panel actions (START_VISIT and COMPLETE_VISIT belong to the practitioner, Part 8). */
export const STAFF_ACTIONS: readonly WorkflowAction[] = [
  "CLAIM",
  "LOG_COMMUNICATION",
  "SET_SERVICE",
  "RECORD_CONSENT",
  "SET_FEE",
  "MARK_AVAILABILITY_CHECKED",
  "ASSIGN",
  "RECORD_ACCEPTANCE",
  "CONFIRM",
  "REASSIGN",
  "MARK_RESCHEDULED",
  "PROPOSE_NEW_TIME",
  "CANCEL",
];

export interface AvailableAction {
  action: WorkflowAction;
  /** Why it is blocked right now (shown to staff); empty when it can run. */
  blockedBy: GuardCode[];
}

/**
 * The actions valid for the booking's status, each with any guard that
 * still blocks it. Actions the status does not allow are left out.
 */
export function availableActions(f: GuardFacts): AvailableAction[] {
  const out: AvailableAction[] = [];
  for (const action of STAFF_ACTIONS) {
    const failures = guardFailures(action, f);
    if (failures.includes("WRONG_STATUS")) continue;
    // Consent and acceptance already given are not offered again.
    if (failures.includes("CONSENT_ALREADY_RECORDED") || failures.includes("ALREADY_ACCEPTED")) {
      continue;
    }
    out.push({ action, blockedBy: failures });
  }
  return out;
}

export const CANCEL_REASON_LABELS: Readonly<Record<CancelReason, string>> = Object.freeze({
  CUSTOMER_REQUEST: "Customer asked to cancel",
  OUT_OF_AREA: "Outside our coverage area",
  NO_PRACTITIONER: "No suitable practitioner available",
  UNREACHABLE: "Could not reach the customer",
  SPAM_OR_INVALID: "Spam or not a real request",
  NOT_SUITABLE: "Not suitable for a home visit",
  OTHER: "Other reason",
});

export const ACTION_LABELS: Readonly<Record<WorkflowAction, string>> = Object.freeze({
  CLAIM: "Claim request",
  LOG_COMMUNICATION: "Log a communication",
  SET_SERVICE: "Set the service",
  RECORD_CONSENT: "Record sharing consent",
  SET_FEE: "Set the quoted fee",
  MARK_AVAILABILITY_CHECKED: "Mark availability checked",
  ASSIGN: "Assign a practitioner",
  RECORD_ACCEPTANCE: "Record customer acceptance",
  CONFIRM: "Confirm the visit",
  REASSIGN: "Reassign or change the arrival window",
  START_VISIT: "Start visit",
  COMPLETE_VISIT: "Complete visit",
  MARK_RESCHEDULED: "Reschedule",
  PROPOSE_NEW_TIME: "Propose a new time",
  CANCEL: "Cancel the request",
});
