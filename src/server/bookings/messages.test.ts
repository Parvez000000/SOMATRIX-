import { describe, expect, it } from "vitest";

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
    expect(text).toContain("112");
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
