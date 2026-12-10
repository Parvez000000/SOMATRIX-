/** Customer-facing labels for booking statuses (CLAUDE.md "Booking flow"; use these exact labels). */
export const STATUS_LABELS = {
  REQUEST_RECEIVED: "Request received",
  AWAITING_CUSTOMER_CALL: "Awaiting customer call",
  AVAILABILITY_CHECKED: "Availability checked",
  PRACTITIONER_ASSIGNED: "Practitioner assigned",
  CONFIRMED: "Confirmed",
  VISIT_IN_PROGRESS: "Visit in progress",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
  RESCHEDULED: "Rescheduled",
} as const;

export type BookingStatusName = keyof typeof STATUS_LABELS;

/** The normal path a request takes, in order. */
export const STATUS_PATH: readonly BookingStatusName[] = [
  "REQUEST_RECEIVED",
  "AWAITING_CUSTOMER_CALL",
  "AVAILABILITY_CHECKED",
  "PRACTITIONER_ASSIGNED",
  "CONFIRMED",
  "VISIT_IN_PROGRESS",
  "COMPLETED",
];

/** Preferred time slots as customers see them (Asia/Kolkata). */
export const TIME_SLOT_LABELS = {
  MORNING: "Morning, 8 am to 12 noon",
  AFTERNOON: "Afternoon, 12 noon to 4 pm",
  EVENING: "Evening, 4 pm to 8 pm",
} as const;

export const AGE_BAND_LABELS = {
  UNDER_18: "Under 18",
  AGE_18_59: "18 to 59",
  AGE_60_PLUS: "60 or above",
} as const;
