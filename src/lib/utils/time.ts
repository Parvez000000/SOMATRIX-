/** Times are stored in UTC and shown in Asia/Kolkata. */
export const APP_TIME_ZONE = "Asia/Kolkata";

const dateFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: APP_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Calendar date (YYYY-MM-DD) in Asia/Kolkata for an instant. */
export function istDateString(instant: Date): string {
  return dateFmt.format(instant);
}

/** A YYYY-MM-DD string as the Date Prisma stores in a @db.Date column. */
export function dateOnlyToDb(date: string): Date {
  return new Date(`${date}T00:00:00.000Z`);
}

/** A @db.Date value back to YYYY-MM-DD. */
export function dbDateToString(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Whole days from `a` to `b` (both YYYY-MM-DD). */
export function daysBetween(a: string, b: string): number {
  return Math.round((dateOnlyToDb(b).getTime() - dateOnlyToDb(a).getTime()) / 86_400_000);
}

const IST_DATETIME = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

/** A UTC instant shown in India time, e.g. "10 Dec 2026, 4:52 pm". */
export function formatIst(instant: Date): string {
  return IST_DATETIME.format(instant);
}

/** India has no daylight saving: Asia/Kolkata is always UTC+05:30. */
const IST_OFFSET_MS = (5 * 60 + 30) * 60_000;

/** The UTC instant for a wall-clock minute (0-1440) on a YYYY-MM-DD date in Asia/Kolkata. */
export function istWallClockToUtc(date: string, minuteOfDay: number): Date {
  return new Date(dateOnlyToDb(date).getTime() - IST_OFFSET_MS + minuteOfDay * 60_000);
}

/** Minutes after midnight in Asia/Kolkata for an instant. */
export function istMinuteOfDay(instant: Date): number {
  const shifted = new Date(instant.getTime() + IST_OFFSET_MS);
  return shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
}

/** Day of week (0 = Sunday) of a YYYY-MM-DD date. */
export function weekdayOf(date: string): number {
  return dateOnlyToDb(date).getUTCDay();
}

/** "09:30" style text for a minute of the day. */
export function formatMinute(minuteOfDay: number): string {
  const h = Math.floor(minuteOfDay / 60);
  const m = minuteOfDay % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Preferred time slots (Asia/Kolkata wall clock, minutes after midnight). */
export const TIME_SLOT_MINUTES = {
  MORNING: { start: 8 * 60, end: 12 * 60 },
  AFTERNOON: { start: 12 * 60, end: 16 * 60 },
  EVENING: { start: 16 * 60, end: 20 * 60 },
} as const;

/** A YYYY-MM-DD date plus n days. */
export function addDays(date: string, n: number): string {
  return dbDateToString(new Date(dateOnlyToDb(date).getTime() + n * 86_400_000));
}

const LONG_DATE = new Intl.DateTimeFormat("en-IN", {
  timeZone: "UTC",
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});

/** A YYYY-MM-DD calendar date as "Monday, 14 December 2026". */
export function formatDateLong(date: string): string {
  return LONG_DATE.format(dateOnlyToDb(date));
}

const IST_TIME = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  hour: "numeric",
  minute: "2-digit",
});

/** A UTC instant as a time of day in India, e.g. "4:30 pm". */
export function formatIstTime(instant: Date): string {
  return IST_TIME.format(instant);
}
