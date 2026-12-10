/**
 * Source-level copy checks for the public site (the e2e tests check the
 * rendered pages too). Excluded services and remote-care features must never
 * be mentioned in UI code.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { PHOTO_SLOTS } from "@/components/ui/photoSlots";

import { BANNED } from "../e2e/pages";

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : /\.(tsx?|css)$/.test(p) ? [p] : [];
  });
}

const UI_SOURCES = [...files("src/app"), ...files("src/components")];

describe("public copy rules in source", () => {
  it("never mentions wet cupping, teleconsultation, video calls, meeting links or online consultation", () => {
    const hits = UI_SOURCES.filter((f) => BANNED.test(readFileSync(f, "utf8")));
    expect(hits).toEqual([]);
  });

  it("uses no gradients, glass effects or emoji in UI code", () => {
    const hits = UI_SOURCES.filter((f) => {
      const src = readFileSync(f, "utf8");
      return (
        /gradient|backdrop-blur|backdrop-filter|bg-clip-text/.test(src) ||
        /\p{Extended_Pictographic}/u.test(src)
      );
    });
    expect(hits).toEqual([]);
  });

  it("the banned-words pattern catches the variants it must", () => {
    for (const s of [
      "Wet cupping",
      "wet-cupping",
      "WET_CUPPING",
      "wet–cupping",
      "Hijama",
      "hijamah",
      "teleconsultation",
      "Video call",
      "meeting link",
      "Online consultation",
    ]) {
      expect(BANNED.test(s), s).toBe(true);
    }
    expect(BANNED.test("Dry cupping therapy")).toBe(false);
  });
});

describe("photo slots", () => {
  const doc = readFileSync("docs/PLACEHOLDERS.md", "utf8");
  it.each(Object.keys(PHOTO_SLOTS))("slot %s is listed in docs/PLACEHOLDERS.md", (name) => {
    expect(doc).toContain(`\`${name}\``);
  });
});
