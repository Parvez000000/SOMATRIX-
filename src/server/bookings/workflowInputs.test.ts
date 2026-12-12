import { describe, expect, it } from "vitest";

import {
  checkFeeAgainstGuidance,
  isValidPreferredDate,
  parseArrivalWindow,
  rupeesToPaise,
} from "./workflowInputs";

// 10:00 IST on 12 Dec 2026.
const NOW = new Date("2026-12-12T04:30:00.000Z");

describe("arrival window", () => {
  it("accepts a future window on one day in India time", () => {
    const r = parseArrivalWindow("2026-12-13", "10:00", "11:30", NOW);
    expect(r).toEqual({
      ok: true,
      start: new Date("2026-12-13T04:30:00.000Z"),
      end: new Date("2026-12-13T06:00:00.000Z"),
    });
  });

  it("rejects past, reversed, too short, too long and malformed windows", () => {
    expect(parseArrivalWindow("2026-12-11", "10:00", "11:00", NOW)).toMatchObject({
      ok: false,
      field: "windowDate",
    });
    expect(parseArrivalWindow("2026-12-12", "09:00", "10:30", NOW)).toMatchObject({
      ok: false,
      field: "windowStart",
    });
    expect(parseArrivalWindow("2026-12-13", "11:00", "10:00", NOW)).toMatchObject({
      ok: false,
      field: "windowEnd",
    });
    expect(parseArrivalWindow("2026-12-13", "10:00", "10:15", NOW)).toMatchObject({
      ok: false,
      field: "windowEnd",
    });
    expect(parseArrivalWindow("2026-12-13", "08:00", "12:30", NOW)).toMatchObject({
      ok: false,
      field: "windowEnd",
    });
    expect(parseArrivalWindow("2027-03-01", "10:00", "11:00", NOW)).toMatchObject({
      ok: false,
      field: "windowDate",
    });
    expect(parseArrivalWindow("tomorrow", "10:00", "11:00", NOW)).toMatchObject({ ok: false });
    expect(parseArrivalWindow("2026-12-13", "25:00", "26:00", NOW)).toMatchObject({
      ok: false,
      field: "windowStart",
    });
  });
});

describe("fee", () => {
  it("parses rupees to integer paise, positive only", () => {
    expect(rupeesToPaise("1200")).toBe(120000);
    expect(rupeesToPaise("1,200.5")).toBe(120050);
    expect(rupeesToPaise("0")).toBeNull();
    expect(rupeesToPaise("-5")).toBeNull();
    expect(rupeesToPaise("12.345")).toBeNull();
    expect(rupeesToPaise("abc")).toBeNull();
  });

  it("flags fees outside the guidance range", () => {
    expect(checkFeeAgainstGuidance(100000, 80000, 150000)).toBe("IN_RANGE");
    expect(checkFeeAgainstGuidance(50000, 80000, 150000)).toBe("BELOW_GUIDANCE");
    expect(checkFeeAgainstGuidance(200000, 80000, 150000)).toBe("ABOVE_GUIDANCE");
    expect(checkFeeAgainstGuidance(200000, null, null)).toBe("NO_GUIDANCE");
  });
});

describe("new preferred date", () => {
  it("is today up to 60 days ahead", () => {
    expect(isValidPreferredDate("2026-12-12", NOW)).toBe(true);
    expect(isValidPreferredDate("2026-12-11", NOW)).toBe(false);
    expect(isValidPreferredDate("2027-02-10", NOW)).toBe(true);
    expect(isValidPreferredDate("2027-02-11", NOW)).toBe(false);
  });
});
