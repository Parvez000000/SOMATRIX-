import { describe, expect, it } from "vitest";

import { neutraliseCell, toCsv } from "./csv";

describe("CSV export", () => {
  it("neutralises cells a spreadsheet would run as formulas", () => {
    for (const bad of ["=1+1", "+91 98765", "-2", "@SUM(A1)", "\tx", "\rx", '=HYPERLINK("x")']) {
      expect(neutraliseCell(bad).startsWith("'")).toBe(true);
    }
    expect(neutraliseCell("SOM-ABCDE-FGHJK")).toBe("SOM-ABCDE-FGHJK");
    expect(neutraliseCell(1200)).toBe("1200");
    expect(neutraliseCell(null)).toBe("");
  });

  it("quotes every cell and escapes quotes", () => {
    expect(toCsv(["a", "b"], [['say "hi"', "=cmd"]])).toBe('"a","b"\r\n"say ""hi""","\'=cmd"\r\n');
  });
});
