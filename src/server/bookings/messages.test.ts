import { describe, expect, it } from "vitest";
import { ATTACK_STRINGS, isInertPlainText } from "../../../tests/attackCorpus";

import { buildMessage, MESSAGE_TEMPLATES, type MessageFacts, templatesFor } from "./messages";

const facts: MessageFacts = {
  contactName: "Asha Verma",
  reference: "SOM-ABCDE-FGHJK",
  serviceName: "Physiotherapy home visit",
  preferredDate: "2026-12-14",
  preferredTimeSlot: "MORNING",
  practitioner: {
    displayName: "Test Practitioner",
    credentials: [{ title: "BPT", issuer: "Test University" }],
  },
  arrivalWindowStart: new Date("2026-12-14T04:30:00Z"),
  arrivalWindowEnd: new Date("2026-12-14T05:30:00Z"),
  quotedFeePaise: 120000,
  status: "CONFIRMED",
  cancellationChargePaise: 10000,
  rescheduleChargePaise: 5000,
  supportPhone: null,
};

describe("message helper", () => {
  it.each(MESSAGE_TEMPLATES)("%s follows the copy rules", (template) => {
    const text = buildMessage(template, facts);
    expect(text).toContain("SOM-ABCDE-FGHJK");
    expect(text).not.toMatch(/emergency|112/i);
    expect(text).not.toMatch(/cure|guarantee|prescri|diagnos/i);
    // No address field exists in MessageFacts, and no health text is used.
    expect(text).not.toMatch(/address|condition|pain/i);
    if (template !== "CONFIRMED" && template !== "REMINDER") {
      expect(text).not.toMatch(/is confirmed/i);
    }
  });

  it("the confirmed message has practitioner, window, fee, pay after visit and charge rules", () => {
    const text = buildMessage("CONFIRMED", facts);
    expect(text).toContain("Test Practitioner, BPT (Test University)");
    expect(text).toMatch(/between .* and /);
    expect(text).toContain("Rs. 1,200");
    expect(text).toContain("after the visit");
    expect(text).toContain("Rs. 100");
    expect(text).toContain("Rs. 50");
  });

  it("offers templates that fit the status", () => {
    expect(templatesFor({ ...facts, status: "REQUEST_RECEIVED", practitioner: null })).toEqual([
      "REQUEST_RECEIVED",
    ]);
    expect(templatesFor(facts)).toContain("CONFIRMED");
    expect(templatesFor({ ...facts, status: "CANCELLED" })).toContain("CANCELLED");
  });
});

describe("message helper: Part 10 attack corpus", () => {
  it.each(ATTACK_STRINGS)(
    "stored text %j cannot add lines, links or hidden characters",
    (attack) => {
      const evil: MessageFacts = {
        ...facts,
        contactName: attack,
        serviceName: attack,
        practitioner: { displayName: attack, credentials: [{ title: attack, issuer: attack }] },
      };
      const clean = buildMessage("CONFIRMED", facts);
      for (const template of MESSAGE_TEMPLATES) {
        const text = buildMessage(template, evil);
        expect(isInertPlainText(text)).toBe(true);
        // Same number of lines as with ordinary values: no injected lines.
        if (template === "CONFIRMED")
          expect(text.split("\n").length).toBe(clean.split("\n").length);
        // The greeting only ever holds name characters.
        expect(text.split("\n")[0]).toMatch(/^Hello( [\p{L}\p{M}.'\u2019-]+)?,$/u);
      }
    },
  );
});
