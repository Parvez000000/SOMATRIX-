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
];

const ALLOWED = [
  "Dry cupping therapy",
  "dry-cupping",
  "Dry Cupping",
  "Physiotherapy home visit",
  "Chiropractic care",
  "Cupping",
  "Wet heat therapy",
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
