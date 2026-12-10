import { describe, expect, it } from "vitest";

import { MAX_ROWS, parseCoverageCsv, splitCsv, validateCoverageEntry } from "./csvImport";

const HEADER = "pin_code,locality,city_or_district";
const csv = (...rows: string[]) => [HEADER, ...rows].join("\n");

describe("coverage CSV import validation", () => {
  it("accepts valid rows (CRLF, BOM, quotes, blank lines, extra spaces)", () => {
    const text = `﻿${HEADER}\r\n110017,Malviya Nagar,South Delhi\r\n\r\n"122002","DLF Phase 1, Gurugram",  Gurugram  \r\n`;
    const out = parseCoverageCsv(text);
    expect(out.errors).toEqual([]);
    expect(out.rows).toEqual([
      { line: 2, pinCode: "110017", locality: "Malviya Nagar", district: "South Delhi", neutralised: false },
      { line: 4, pinCode: "122002", locality: "DLF Phase 1, Gurugram", district: "Gurugram", neutralised: false },
    ]);
  });

  it.each([
    ["011001,Somewhere,Delhi", /6 digits/],
    ["11001,Somewhere,Delhi", /6 digits/],
    ["1100171,Somewhere,Delhi", /6 digits/],
    ["11OO17,Somewhere,Delhi", /6 digits/],
    ["110017,,Delhi", /Locality is empty/],
    ["110017,Somewhere,", /City or district is empty/],
    [`110017,${"a".repeat(81)},Delhi`, /longer than 80/],
    ["110017,<script>x</script>,Delhi", /not allowed/],
    ["110017,Some\u0007where,Delhi", /not allowed/],
    ["110017,Somewhere", /Expected 3 values/],
    ["110017,Somewhere,Delhi,extra", /Expected 3 values/],
  ])("rejects the bad row %j", (row, message) => {
    const out = parseCoverageCsv(csv("110001,Connaught Place,New Delhi", row));
    expect(out.rows.map((r) => r.pinCode)).toEqual(["110001"]);
    expect(out.errors).toHaveLength(1);
    expect(out.errors[0]!.line).toBe(3);
    expect(out.errors[0]!.message).toMatch(message);
  });

  it("rejects duplicate pin codes", () => {
    const out = parseCoverageCsv(csv("110017,A,B", "110018,C,D", "110017,E,F"));
    expect(out.errors).toEqual([{ line: 4, message: "Pin code 110017 is repeated (first on line 2)." }]);
  });

  it("rejects a wrong header, an empty file, too many rows and an unclosed quote", () => {
    expect(parseCoverageCsv("pin,locality,city\n110017,A,B").errors[0]!.message).toMatch(/first row/);
    expect(parseCoverageCsv("").errors[0]!.message).toMatch(/empty/);
    expect(parseCoverageCsv(HEADER).errors[0]!.message).toMatch(/no rows/);
    const many = Array.from({ length: MAX_ROWS + 1 }, (_, i) => `${110000 + i},A,B`);
    expect(parseCoverageCsv(csv(...many)).errors[0]!.message).toMatch(/more than 2000 rows/);
    expect(parseCoverageCsv(csv('110017,"Open,B')).errors[0]!.message).toMatch(/not closed/);
    expect(parseCoverageCsv("x".repeat(300 * 1024)).errors[0]!.message).toMatch(/larger than/);
  });

  it("stores formula-like cells as inert text and never evaluates them", () => {
    const out = parseCoverageCsv(
      csv(
        `110017,"=HYPERLINK(""http://example.invalid"",""Click"")",South Delhi`,
        "110018,+1+1,@SUM(A1)",
        "110019,-2+3,Delhi",
        '110020,"=1+1",Delhi',
      ),
    );
    expect(out.errors).toEqual([]);
    expect(out.rows.map((r) => [r.locality, r.district, r.neutralised])).toEqual([
      ['\'=HYPERLINK("http://example.invalid","Click")', "South Delhi", true],
      ["'+1+1", "'@SUM(A1)", true],
      ["'-2+3", "Delhi", true],
      ["'=1+1", "Delhi", true],
    ]);
  });

  it("refuses a formula value that would be too long once made inert", () => {
    const { problems } = validateCoverageEntry("110017", `=${"a".repeat(79)}`, "Delhi");
    expect(problems.join(" ")).toMatch(/under 80/);
  });

  it("splits RFC 4180 quoted fields", () => {
    expect(splitCsv('a,"b ""quoted"", c",d\n')).toEqual([
      { line: 1, fields: ["a", 'b "quoted", c', "d"] },
    ]);
  });
});
