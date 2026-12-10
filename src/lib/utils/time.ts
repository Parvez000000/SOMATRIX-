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
