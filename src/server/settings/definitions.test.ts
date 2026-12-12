import { describe, expect, it } from "vitest";

import { DEFAULT_SETTINGS, resolveSettings } from "./definitions";

describe("settings", () => {
  it("has the brief's defaults", () => {
    expect(DEFAULT_SETTINGS).toEqual({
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
      urgentKeywords: [
        "chest pain",
        "cannot breathe",
        "can't breathe",
        "unconscious",
        "severe bleeding",
        "head injury",
      ],
      retentionDaysSensitive: null,
    });
  });

  it("keeps retention unset unless a valid number of days is stored", () => {
    expect(resolveSettings([]).retentionDaysSensitive).toBeNull();
    expect(
      resolveSettings([{ key: "retentionDaysSensitive", value: 365 }]).retentionDaysSensitive,
    ).toBe(365);
    expect(
      resolveSettings([{ key: "retentionDaysSensitive", value: 5 }]).retentionDaysSensitive,
    ).toBeNull();
    expect(
      resolveSettings([{ key: "retentionDaysSensitive", value: "365" }]).retentionDaysSensitive,
    ).toBeNull();
  });

  it("uses stored values and falls back on invalid ones", () => {
    const s = resolveSettings([
      { key: "visibilityHoursBefore", value: 6 },
      { key: "visibilityHoursAfter", value: 10_000 },
      { key: "cancellationChargePaise", value: "100" },
      { key: "unknown", value: 1 },
    ]);
    expect(s.visibilityHoursBefore).toBe(6);
    expect(s.visibilityHoursAfter).toBe(12);
    expect(s.cancellationChargePaise).toBe(10000);
    expect(s).not.toHaveProperty("unknown");
  });

  it("accepts an urgent keyword list and rejects a bad one", () => {
    expect(
      resolveSettings([{ key: "urgentKeywords", value: ["Fainted "] }]).urgentKeywords,
    ).toEqual(["fainted"]);
    expect(
      resolveSettings([{ key: "urgentKeywords", value: "chest pain" }]).urgentKeywords,
    ).toEqual(DEFAULT_SETTINGS.urgentKeywords);
  });
});
