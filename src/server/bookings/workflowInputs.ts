/**
 * Pure checks for staff workflow inputs (Part 7): the arrival window, the
 * quoted fee and a new preferred date. Unit tested in workflowInputs.test.ts.
 */
import { addDays, istDateString, istWallClockToUtc } from "@/lib/utils/time";

export const WINDOW_MIN_MINUTES = 30;
export const WINDOW_MAX_MINUTES = 4 * 60;
/** Requests (and new preferred dates) may be for today up to this many days ahead. */
export const MAX_DAYS_AHEAD = 60;

export type WindowResult =
  | { ok: true; start: Date; end: Date }
  | { ok: false; field: "windowDate" | "windowStart" | "windowEnd"; message: string };

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

function minuteOf(text: string): number | null {
  const m = HHMM.exec(text);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/**
 * An arrival window typed in India time: a date and a start and end time on
 * that day. It must be in the future, end after it starts, last between 30
 * minutes and 4 hours, and be no more than MAX_DAYS_AHEAD days away.
 */
export function parseArrivalWindow(
  date: string,
  startTime: string,
  endTime: string,
  now: Date,
): WindowResult {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) {
    return { ok: false, field: "windowDate", message: "Enter the visit date." };
  }
  const today = istDateString(now);
  if (date < today) return { ok: false, field: "windowDate", message: "The date has passed." };
  if (date > addDays(today, MAX_DAYS_AHEAD)) {
    return {
      ok: false,
      field: "windowDate",
      message: `Choose a date within ${MAX_DAYS_AHEAD} days.`,
    };
  }
  const s = minuteOf(startTime);
  if (s === null) return { ok: false, field: "windowStart", message: "Enter a start time." };
  const e = minuteOf(endTime);
  if (e === null) return { ok: false, field: "windowEnd", message: "Enter an end time." };
  if (e <= s) {
    return { ok: false, field: "windowEnd", message: "The end time must be after the start time." };
  }
  if (e - s < WINDOW_MIN_MINUTES) {
    return { ok: false, field: "windowEnd", message: "The window must be at least 30 minutes." };
  }
  if (e - s > WINDOW_MAX_MINUTES) {
    return { ok: false, field: "windowEnd", message: "The window must be 4 hours or shorter." };
  }
  const start = istWallClockToUtc(date, s);
  const end = istWallClockToUtc(date, e);
  if (start.getTime() <= now.getTime()) {
    return { ok: false, field: "windowStart", message: "The window must start in the future." };
  }
  return { ok: true, start, end };
}

/** "1250" or "1250.50" rupees to integer paise; null when not a positive amount. */
export function rupeesToPaise(text: string): number | null {
  const m = /^(\d{1,6})(?:\.(\d{1,2}))?$/.exec(text.trim().replace(/,/g, ""));
  if (!m) return null;
  const paise = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0") || "0");
  return paise > 0 ? paise : null;
}

export type FeeCheck = "IN_RANGE" | "BELOW_GUIDANCE" | "ABOVE_GUIDANCE" | "NO_GUIDANCE";

/** Where a quoted fee falls against the service's fee guidance. Outside is allowed but flagged. */
export function checkFeeAgainstGuidance(
  feePaise: number,
  minPaise: number | null,
  maxPaise: number | null,
): FeeCheck {
  if (minPaise === null && maxPaise === null) return "NO_GUIDANCE";
  if (minPaise !== null && feePaise < minPaise) return "BELOW_GUIDANCE";
  if (maxPaise !== null && feePaise > maxPaise) return "ABOVE_GUIDANCE";
  return "IN_RANGE";
}

/** A new preferred date: today up to MAX_DAYS_AHEAD days ahead (India calendar). */
export function isValidPreferredDate(date: string, now: Date): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) {
    return false;
  }
  const today = istDateString(now);
  return date >= today && date <= addDays(today, MAX_DAYS_AHEAD);
}
