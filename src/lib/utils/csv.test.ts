import { describe, expect, it } from "vitest";
import { ATTACK_STRINGS } from "../../../tests/attackCorpus";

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

describe("CSV export: Part 10 attack corpus", () => {
  it("neutralises formulas after leading spaces, line breaks and full-width signs", () => {
    for (const bad of [
      "  =1+1",
      "\n=1+1",
      "\uff1d1+1",
      "\uff0bx",
      "\uff0d1",
      "\uff20SUM(A1)",
      "\u3000=1",
    ]) {
      expect(neutraliseCell(bad).startsWith("'")).toBe(true);
    }
    expect(neutraliseCell(-200)).toBe("-200");
    expect(neutraliseCell(Number.NaN)).toBe("");
  });

  it.each(ATTACK_STRINGS)("a cell holding %j cannot become a formula or a new cell", (attack) => {
    const csv = toCsv(["h"], [[attack]]);
    const body = csv.slice('"h"\r\n'.length, -2);
    // One quoted cell: starts and ends with a quote, inner quotes doubled.
    expect(body.startsWith('"')).toBe(true);
    expect(body.endsWith('"')).toBe(true);
    expect(body.slice(1, -1).replace(/""/g, "")).not.toContain('"');
    const cell = body.slice(1, -1).replace(/""/g, '"');
    expect(/^[\s\u3000]*[=+\-@\uff1d\uff0b\uff0d\uff20]|^[\t\r\n]/.test(cell)).toBe(false);
  });
});
