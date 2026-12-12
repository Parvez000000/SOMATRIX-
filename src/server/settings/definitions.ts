/**
 * Settings stored in the Setting table, with their validation and defaults.
 * Pure module: used by the settings repository and the seed script.
 *
 * Charge values and rules are NEEDS CONFIRMATION by the founders.
 * travelBufferMinutes and defaultVisitMinutes are starting values the
 * founders must tune.
 *
 * urgentKeywords: words or phrases that set the possibleUrgent flag on a new
 * request so staff look at it first. The flag only alerts staff; it never
 * rejects a request. NEEDS CLINICAL REVIEW: the list must be reviewed by a
 * clinician before launch.
 *
 * retentionDaysSensitive (Part 9): when set, the retention job erases the
 * encrypted sensitive fields (address, access instructions, health text,
 * notes) of bookings completed or cancelled more than this many days ago.
 * Unset (null) by default: nothing is erased automatically. NEEDS LEGAL
 * REVIEW: the period must be set from legal advice before launch.
 */
import { z } from "zod";

const int = (min: number, max: number) => z.number().int().min(min).max(max);

export const SETTING_SCHEMAS = {
  cancellationChargePaise: int(0, 1_000_000),
  rescheduleChargePaise: int(0, 1_000_000),
  chargeFromStatus: z.enum(["CONFIRMED", "VISIT_IN_PROGRESS"]),
  visibilityHoursBefore: int(0, 72),
  visibilityHoursAfter: int(0, 72),
  travelBufferMinutes: int(0, 240),
  defaultVisitMinutes: int(15, 480),
  /** Part 8: a practitioner may start a visit from this many minutes before the window starts. */
  startVisitMinutesBefore: int(0, 240),
  /** Part 8: ... until this many hours after the window ends. */
  startVisitHoursAfter: int(0, 24),
  /** Part 8: a started visit may be completed until this many hours after the window ends. */
  completeVisitHoursAfter: int(1, 72),
  urgentKeywords: z.array(z.string().trim().toLowerCase().min(3).max(60)).max(50),
  /** Part 9: NEEDS LEGAL REVIEW. Null = the retention job does nothing. */
  retentionDaysSensitive: int(30, 3650).nullable(),
} as const;

export type SettingKey = keyof typeof SETTING_SCHEMAS;
export type Settings = { [K in SettingKey]: z.output<(typeof SETTING_SCHEMAS)[K]> };

export const DEFAULT_SETTINGS: Settings = Object.freeze({
  cancellationChargePaise: 10000,
  rescheduleChargePaise: 5000,
  chargeFromStatus: "CONFIRMED",
  visibilityHoursBefore: 24,
  visibilityHoursAfter: 12,
  travelBufferMinutes: 30,
  defaultVisitMinutes: 60,
  startVisitMinutesBefore: 60,
  startVisitHoursAfter: 2,
  completeVisitHoursAfter: 24,
  // NEEDS CLINICAL REVIEW
  urgentKeywords: Object.freeze([
    "chest pain",
    "cannot breathe",
    "can't breathe",
    "unconscious",
    "severe bleeding",
    "head injury",
  ]) as string[],
  // NEEDS LEGAL REVIEW: unset until the founders have legal advice on retention.
  retentionDaysSensitive: null,
});

export const SETTING_KEYS = Object.keys(SETTING_SCHEMAS) as SettingKey[];

export function isSettingKey(key: string): key is SettingKey {
  return Object.hasOwn(SETTING_SCHEMAS, key);
}

/**
 * Build Settings from stored rows. Unknown keys are ignored. A missing or
 * invalid stored value falls back to the default, so a bad row can never
 * widen practitioner visibility beyond the schema limits.
 */
export function resolveSettings(rows: { key: string; value: unknown }[]): Settings {
  const out: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const row of rows) {
    if (!isSettingKey(row.key)) continue;
    const parsed = SETTING_SCHEMAS[row.key].safeParse(row.value);
    if (parsed.success) out[row.key] = parsed.data;
  }
  return out as Settings;
}
