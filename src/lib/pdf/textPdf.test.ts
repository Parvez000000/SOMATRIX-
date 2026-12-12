import { describe, expect, it } from "vitest";
import { ATTACK_STRINGS } from "../../../tests/attackCorpus";

import { renderTextPdf, toPdfSafeText, wrapText } from "./textPdf";

const latin1 = (bytes: Uint8Array) => Buffer.from(bytes).toString("latin1");

describe("text PDF writer", () => {
  it("writes a well-formed PDF with a correct cross-reference table", () => {
    const pdf = latin1(
      renderTextPdf({
        title: "Receipt",
        lines: [{ text: "Hello", bold: true }, { text: "World" }],
      }),
    );
    expect(pdf.startsWith("%PDF-1.4")).toBe(true);
    expect(pdf.trimEnd().endsWith("%%EOF")).toBe(true);
    const startxref = Number(/startxref\n(\d+)\n/.exec(pdf)![1]);
    expect(pdf.slice(startxref, startxref + 4)).toBe("xref");
    // Every xref offset points at the start of its object.
    const entries = [...pdf.slice(startxref).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) =>
      Number(m[1]),
    );
    entries.forEach((offset, i) => {
      expect(pdf.slice(offset).startsWith(`${i + 1} 0 obj`)).toBe(true);
    });
    expect(pdf).toContain("(Hello) Tj");
    expect(pdf).toContain("/F2 11 Tf");
  });

  it("escapes parentheses and backslashes so text cannot end the string", () => {
    const pdf = latin1(renderTextPdf({ title: "t", lines: [{ text: "a) Tj (b\\" }] }));
    expect(pdf).toContain("(a\\) Tj \\(b\\\\) Tj");
  });

  it("replaces characters outside the safe set", () => {
    expect(toPdfSafeText("₹ 1,200 — ok")).toBe("Rs. 1,200 - ok");
    expect(toPdfSafeText("line\nbreak\u0000")).toBe("line?break?");
    expect(toPdfSafeText("नमस्ते")).toMatch(/^\?+$/);
  });

  it("wraps long text and splits very long words", () => {
    const lines = wrapText("word ".repeat(60), 11);
    expect(lines.length).toBeGreaterThan(1);
    expect(wrapText("x".repeat(500), 11).length).toBeGreaterThan(1);
  });

  it("adds pages when the text does not fit on one", () => {
    const pdf = latin1(
      renderTextPdf({ title: "t", lines: Array.from({ length: 120 }, () => ({ text: "line" })) }),
    );
    expect(/\/Count (\d+)/.exec(pdf)![1]).toBe("3");
  });
});

describe("text PDF writer: Part 10 attack corpus", () => {
  it.each(ATTACK_STRINGS)("%j stays inside one PDF string and is printable", (attack) => {
    const pdf = latin1(renderTextPdf({ title: attack, lines: [{ text: attack }] }));
    // Every text operator is a single, balanced literal string.
    const strings = [...pdf.matchAll(/\((?:\\.|[^\\()])*\) Tj/g)];
    const tjCount = (pdf.match(/ Tj ET/g) ?? []).length;
    expect(strings.length).toBe(tjCount);
    // Only printable characters inside the content streams (no control bytes from input).
    for (const m of strings) expect(m[0]).toMatch(/^[\x20-\x7e\u00c0-\u00ff]+$/);
    // Nothing from the input becomes a PDF action or JavaScript.
    expect(pdf).not.toMatch(/\/JavaScript|\/JS|\/OpenAction|\/AA|\/Launch|\/URI/);
    expect(pdf.trimEnd().endsWith("%%EOF")).toBe(true);
  });
});
