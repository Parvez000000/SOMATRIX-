import { describe, expect, it } from "vitest";

import { DEFAULT_SETTINGS } from "@/server/settings/definitions";

import { mentionsServiceNotOffered, mentionsUrgentKeyword } from "./flags";

const KEYWORDS = DEFAULT_SETTINGS.urgentKeywords;

describe("possibleUrgent", () => {
  it.each([
    "He has CHEST PAIN since morning",
    "She can’t breathe properly",
    "found unconscious",
    "Severe   bleeding from the knee",
    "Fell and had a head injury",
  ])("flags %s", (text) => {
    expect(mentionsUrgentKeyword([null, text], KEYWORDS)).toBe(true);
  });

  it.each(["back pain for months", "headache sometimes", "chest painting class", ""])(
    "does not flag %s",
    (text) => {
      expect(mentionsUrgentKeyword([text], KEYWORDS)).toBe(false);
    },
  );

  it("uses the configured list", () => {
    expect(mentionsUrgentKeyword(["he fainted"], ["fainted"])).toBe(true);
    expect(mentionsUrgentKeyword(["he fainted"], [])).toBe(false);
  });
});

describe("serviceNotOffered", () => {
  it("flags wet cupping in any spelling", () => {
    expect(mentionsServiceNotOffered(["I want Wet - Cupping"], [])).toBe(true);
    expect(mentionsServiceNotOffered(["hijamah please"], [])).toBe(true);
    expect(mentionsServiceNotOffered(["dry cupping please"], [])).toBe(false);
  });

  it("flags services that are not listed right now", () => {
    expect(
      mentionsServiceNotOffered(["Can you do chiropractic care?"], ["Chiropractic care"]),
    ).toBe(true);
    expect(mentionsServiceNotOffered(["knee pain"], ["Chiropractic care"])).toBe(false);
    expect(mentionsServiceNotOffered([undefined, null], ["Chiropractic care"])).toBe(false);
  });
});
