import { describe, expect, it } from "vitest";

import { daysBetween, dbDateToString, dateOnlyToDb, istDateString } from "./time";

describe("time helpers", () => {
  it("uses the Asia/Kolkata calendar date", () => {
    // 20:00 UTC is 01:30 the next day in IST.
    expect(istDateString(new Date("2027-01-15T20:00:00Z"))).toBe("2027-01-16");
    expect(istDateString(new Date("2027-01-15T18:00:00Z"))).toBe("2027-01-15");
  });

  it("round-trips date-only values", () => {
    expect(dbDateToString(dateOnlyToDb("2027-03-01"))).toBe("2027-03-01");
    expect(daysBetween("2027-02-27", "2027-03-01")).toBe(2);
  });
});
