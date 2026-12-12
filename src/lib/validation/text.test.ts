import { describe, expect, it } from "vitest";

import { ATTACK_STRINGS, isInertPlainText } from "../../../tests/attackCorpus";

import {
  isCleanText,
  optionalPlain,
  personName,
  placeName,
  plainText,
  requiredPlain,
  sanitizeText,
} from "./text";

describe("sanitizeText", () => {
  it("normalises to NFC", () => {
    expect(sanitizeText("é")).toBe("é");
  });

  it("removes null bytes, control characters, bidi controls and zero-width characters", () => {
    expect(sanitizeText("abc\u0000def")).toBe("abcdef");
    expect(sanitizeText("a\u0007b\u001b[31mc")).toBe("ab[31mc");
    expect(sanitizeText("safe‮txt.exe")).toBe("safetxt.exe");
    expect(sanitizeText("⁦x⁩")).toBe("x");
    expect(sanitizeText("zero​width﻿")).toBe("zerowidth");
    expect(sanitizeText("a\u0085b")).toBe("a b");
  });

  it("keeps the joiners Indian scripts need", () => {
    expect(sanitizeText("क्‍ष")).toBe("क्‍ष");
    expect(sanitizeText("क्‌ष")).toBe("क्‌ष");
  });

  it("folds single-line text onto one line and trims", () => {
    expect(sanitizeText("  Name\r\nBcc: x@example.com \t ")).toBe("Name Bcc: x@example.com");
    expect(sanitizeText("a b c")).toBe("a b c");
    expect(sanitizeText("a  b")).toBe("a b");
  });

  it("keeps line breaks in multi-line text, normalised", () => {
    expect(sanitizeText(" one \r\n two\r three \n\n\n\n\nfour ", { multiline: true })).toBe(
      "one\ntwo\nthree\n\n\nfour",
    );
  });

  it("leaves markup as literal text (it is never interpreted)", () => {
    expect(sanitizeText("<script>alert(1)</script>")).toBe("<script>alert(1)</script>");
  });

  it.each(ATTACK_STRINGS)("produces inert, stable text for %j", (attack) => {
    for (const multiline of [false, true]) {
      const out = sanitizeText(attack, { multiline });
      expect(isInertPlainText(out)).toBe(true);
      expect(sanitizeText(out, { multiline })).toBe(out);
      expect(isCleanText(out, { multiline })).toBe(true);
      if (!multiline) expect(out).not.toMatch(/[\n\t]/);
    }
  });
});

describe("text schemas", () => {
  it("enforce the limit after sanitising and refuse huge input early", () => {
    expect(plainText(5).safeParse("ab\u0000cde").success).toBe(true);
    expect(plainText(5).safeParse("abcdef").success).toBe(false);
    expect(plainText(500).safeParse("A".repeat(5000)).success).toBe(false);
    expect(requiredPlain(10, "X").safeParse(" ​ ").success).toBe(false);
    expect(optionalPlain(10).parse("   ")).toBeUndefined();
  });

  it("names allow letters in any script and a little punctuation only", () => {
    for (const ok of ["Asha Verma", "D'Souza", "Mary-Ann O’Neil", "R. K. Gupta", "अनिता शर्मा"]) {
      expect(personName(80).safeParse(ok).success).toBe(true);
    }
    for (const bad of [
      "<b>x</b>",
      "=HYPERLINK(1)",
      "John1",
      "a@b",
      "{{7*7}}",
      "-dash",
      "' or 1=1",
    ]) {
      expect(personName(80).safeParse(bad).success).toBe(false);
    }
  });

  it("place names allow digits and simple punctuation", () => {
    for (const ok of ["Sector 62", "Lajpat Nagar II", "Phase-2, DLF (Gurugram)", "C/O Market"]) {
      expect(placeName(80).safeParse(ok).success).toBe(true);
    }
    for (const bad of ["<script>", "=1+1", "javascript:alert(1)", "{{x}}"]) {
      expect(placeName(80).safeParse(bad).success).toBe(false);
    }
  });

  it.each(ATTACK_STRINGS)("every text helper refuses or cleans %j", (attack) => {
    for (const schema of [
      plainText(300),
      plainText(300, { multiline: true }),
      optionalPlain(300),
    ]) {
      const r = schema.safeParse(attack);
      if (r.success && typeof r.data === "string") {
        expect(isInertPlainText(r.data)).toBe(true);
        expect(r.data.length).toBeLessThanOrEqual(300);
      }
    }
  });
});
