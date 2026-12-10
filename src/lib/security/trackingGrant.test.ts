import { describe, expect, it } from "vitest";

import { createTrackingGrant, TRACKING_GRANT_SECONDS, verifyTrackingGrant } from "./trackingGrant";

const SECRET = "a".repeat(44);
const ID = "11111111-1111-4111-8111-111111111111";
const NOW = new Date("2026-12-10T08:00:00Z");

describe("tracking grant", () => {
  it("names one booking and expires after 30 minutes", () => {
    const { value, expiresAt } = createTrackingGrant(SECRET, ID, NOW);
    expect(verifyTrackingGrant(SECRET, value, NOW)).toBe(ID);
    expect(expiresAt.getTime() - NOW.getTime()).toBe(TRACKING_GRANT_SECONDS * 1000);
    const later = new Date(NOW.getTime() + TRACKING_GRANT_SECONDS * 1000);
    expect(verifyTrackingGrant(SECRET, value, later)).toBeNull();
  });

  it("rejects tampering, other secrets and junk", () => {
    const { value } = createTrackingGrant(SECRET, ID, NOW);
    const other = "22222222-2222-4222-8222-222222222222";
    expect(verifyTrackingGrant(SECRET, value.replace(ID, other), NOW)).toBeNull();
    const [id, , mac] = value.split(".");
    expect(verifyTrackingGrant(SECRET, `${id}.99999999999.${mac}`, NOW)).toBeNull();
    expect(verifyTrackingGrant("b".repeat(44), value, NOW)).toBeNull();
    for (const junk of [undefined, null, "", "a.b.c", "x".repeat(500)]) {
      expect(verifyTrackingGrant(SECRET, junk, NOW)).toBeNull();
    }
    expect(() => createTrackingGrant(SECRET, "not-a-uuid", NOW)).toThrow();
  });
});
