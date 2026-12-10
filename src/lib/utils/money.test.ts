import { describe, expect, it } from "vitest";

import { formatRupees } from "./money";

describe("formatRupees", () => {
  it.each([
    [10000, "Rs.\u00a0100"],
    [5000, "Rs.\u00a050"],
    [125000, "Rs.\u00a01,250"],
    [12345678, "Rs.\u00a01,23,456.78"],
    [0, "Rs.\u00a00"],
    [150, "Rs.\u00a01.50"],
  ])("%i paise -> %s", (paise, text) => {
    expect(formatRupees(paise)).toBe(text);
  });

  it("refuses fractions of a paisa", () => {
    expect(() => formatRupees(1.5)).toThrow(TypeError);
  });
});
