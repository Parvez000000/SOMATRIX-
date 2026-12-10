import { describe, expect, it } from "vitest";

import {
  CROCKFORD_ALPHABET,
  formatReferenceCode,
  generateReferenceCode,
  parseReferenceCode,
} from "./referenceCode";

describe("reference codes", () => {
  it("generates 10 Crockford characters, randomly", () => {
    const codes = new Set(Array.from({ length: 500 }, generateReferenceCode));
    expect(codes.size).toBe(500);
    for (const c of codes) {
      expect(c).toHaveLength(10);
      for (const ch of c) expect(CROCKFORD_ALPHABET).toContain(ch);
    }
  });

  it("formats and parses", () => {
    expect(formatReferenceCode("ABCDE12345")).toBe("SOM-ABCDE-12345");
    expect(parseReferenceCode("som-abcde-12345")).toBe("ABCDE12345");
    expect(parseReferenceCode(" SOM ABCDE 12345 ")).toBe("ABCDE12345");
    expect(parseReferenceCode("SOM-OIL00-00000")).toBe("01100" + "00000");
    expect(parseReferenceCode("SOM-ABCDE-1234")).toBeNull();
    expect(parseReferenceCode("SOM-ABCDE-1234U")).toBeNull();
  });
});
