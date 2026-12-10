import type { FormValues } from "@/server/bookings/requestForm";

export type BookingStep = 1 | 2 | 3;

/** State of the /book form between steps. Holds only what the customer typed. */
export interface BookingFormState {
  step: BookingStep;
  values: FormValues;
  /** Increases on every answer, so each step's fields remount with the saved values. */
  seq: number;
  fieldErrors?: Record<string, string[]>;
  message?: string;
  requestId?: string;
  /** The pin code is outside the coverage list. */
  notCovered?: boolean;
  /** The request was saved; the form is now empty and the browser moves to /book/received. */
  sent?: boolean;
}

export const INITIAL_BOOKING_STATE: BookingFormState = { step: 1, values: {}, seq: 0 };
