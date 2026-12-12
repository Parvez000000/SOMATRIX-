import { describe, expect, it } from "vitest";

import {
  assertServiceAllowed,
  ExcludedServiceError,
  isExcludedServiceText,
  mentionsExcludedService,
} from "./serviceGuard";

const BLOCKED = [
  "Wet Cupping",
  "wet cupping",
  "WET CUPPING",
  "wet-cupping",
  "wet_cupping",
  "wetcupping",
  "Wet  -  Cupping",
  "wet–cupping", // en dash (the brief showed a garbled separator)
  "wet‑cupping", // non-breaking hyphen
  "wet cupping", // non-breaking space
  "wet\tcupping",
  "Ｗｅｔ Ｃｕｐｐｉｎｇ", // full-width letters
  "Hijama",
  "hijamah",
  "HIJAMAH",
  "hijamah therapy",
  "Hijama (wet cupping)",
  "hi-ja_ma",
  "Cupping: wet cupping therapy",
  // Part 14 (finding F-01): disguises that got through the first version.
  "Wet.Cupping",
  "Wet/Cupping",
  "Wet • Cupping",
  "Cupping (wet)",
  "Cupping - wet",
  "Wet and dry cupping",
  "Wet cups therapy",
  "Wet\u200dcupping", // zero-width joiner (kept by the text sanitiser for Indian scripts)
  "Wet\u200ccupping", // zero-width non-joiner
  "W\u0435t cupping", // Cyrillic small ie
  "W\u0415\u0422 CUPPING", // Cyrillic capital ie and te
  "W\u00e9t c\u00fapping", // accents
  "W3t cupp1ng",
  "Hij\u0430ma", // Cyrillic a
  "H.i.j.a.m.a",
  "Hijjama",
  "Hiyama therapy",
  "\u062d\u062c\u0627\u0645\u0629", // Arabic
  "\u062d\u062c\u0627\u0645\u06c1", // Urdu
  "\u0939\u093f\u091c\u093e\u092e\u093e", // Devanagari
  "\u0939\u093f\u091c\u093c\u093e\u092e\u093e", // Devanagari with nukta
];

const ALLOWED = [
  "Dry cupping therapy",
  "dry-cupping",
  "Dry Cupping",
  "Physiotherapy home visit",
  "Chiropractic care",
  "Cupping",
  "Wet heat therapy",
  "Wet heat therapy and dry cupping",
  "Hi, jammed my knee yesterday",
  "Between cupping sessions",
  "Sweet cupcakes",
  "Neck pain after a fall",
  "\u0939\u091c\u093c\u092e", // Hindi word for "digest", not hijama
  "",
];

describe("wet cupping guard", () => {
  it.each(BLOCKED)("blocks %j", (text) => {
    expect(isExcludedServiceText(text)).toBe(true);
    expect(() => assertServiceAllowed({ name: text, slug: "ok-slug" })).toThrow(
      ExcludedServiceError,
    );
    expect(() => assertServiceAllowed({ name: "Fine name", slug: text })).toThrow(
      ExcludedServiceError,
    );
  });

  it.each(ALLOWED)("allows %j", (text) => {
    expect(isExcludedServiceText(text)).toBe(false);
  });

  it("allows dry cupping as a service", () => {
    expect(() =>
      assertServiceAllowed({ name: "Dry cupping therapy", slug: "dry-cupping-therapy" }),
    ).not.toThrow();
  });

  it("flags free text that mentions wet cupping without throwing", () => {
    expect(mentionsExcludedService("Back pain", null, "I want hijama")).toBe(true);
    expect(mentionsExcludedService("Back pain", undefined, "dry cupping please")).toBe(false);
  });

  it("has no switch to turn it off", async () => {
    const mod = await import("./serviceGuard");
    expect(Object.keys(mod).sort()).toEqual([
      "ExcludedServiceError",
      "assertServiceAllowed",
      "isExcludedServiceText",
      "mentionsExcludedService",
      "normaliseServiceText",
    ]);
  });
});
