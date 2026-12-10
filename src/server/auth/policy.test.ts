import { describe, expect, it } from "vitest";

import {
  lockoutDurationMs,
  SESSION_TIMEOUTS,
  sessionExpiries,
  sessionStage,
  touchedIdleExpiry,
} from "./policy";

const MIN = 60_000;

describe("progressive lockout", () => {
  it("does not lock before 5 failures", () => {
    for (let n = 0; n < 5; n++) expect(lockoutDurationMs(n)).toBe(0);
  });
  it("locks for 1 minute at 5 failures and doubles, capped at 1 hour", () => {
    expect(lockoutDurationMs(5)).toBe(1 * MIN);
    expect(lockoutDurationMs(6)).toBe(2 * MIN);
    expect(lockoutDurationMs(7)).toBe(4 * MIN);
    expect(lockoutDurationMs(10)).toBe(32 * MIN);
    expect(lockoutDurationMs(11)).toBe(60 * MIN);
    expect(lockoutDurationMs(500)).toBe(60 * MIN);
  });
});

describe("session timeouts", () => {
  it("are shorter for staff and shortest for ADMIN", () => {
    const { CUSTOMER, PRACTITIONER, REPRESENTATIVE, ADMIN } = SESSION_TIMEOUTS;
    expect(ADMIN.idleMs).toBeLessThan(REPRESENTATIVE.idleMs);
    expect(REPRESENTATIVE.idleMs).toBeLessThan(PRACTITIONER.idleMs);
    expect(PRACTITIONER.idleMs).toBeLessThan(CUSTOMER.idleMs);
    expect(ADMIN.absoluteMs).toBeLessThanOrEqual(REPRESENTATIVE.absoluteMs);
    expect(REPRESENTATIVE.absoluteMs).toBeLessThanOrEqual(PRACTITIONER.absoluteMs);
    expect(PRACTITIONER.absoluteMs).toBeLessThan(CUSTOMER.absoluteMs);
  });

  it("never lets the idle expiry pass the absolute expiry", () => {
    const now = new Date("2026-12-10T10:00:00Z");
    const { expiresAt, idleExpiresAt } = sessionExpiries("ADMIN", now);
    expect(idleExpiresAt.getTime() - now.getTime()).toBe(15 * MIN);
    expect(expiresAt.getTime() - now.getTime()).toBe(8 * 60 * MIN);
    const late = new Date(expiresAt.getTime() - MIN);
    expect(touchedIdleExpiry("ADMIN", late, expiresAt)).toEqual(expiresAt);
  });
});

describe("session stage", () => {
  it("requires enrolment for ADMIN and REPRESENTATIVE without 2FA", () => {
    expect(sessionStage({ role: "ADMIN", totpEnabled: false, mfaPassed: false })).toBe(
      "MFA_ENROLMENT",
    );
    expect(sessionStage({ role: "REPRESENTATIVE", totpEnabled: false, mfaPassed: false })).toBe(
      "MFA_ENROLMENT",
    );
  });
  it("requires the challenge whenever 2FA is on and not yet passed", () => {
    for (const role of ["ADMIN", "REPRESENTATIVE", "PRACTITIONER"] as const) {
      expect(sessionStage({ role, totpEnabled: true, mfaPassed: false })).toBe("MFA_CHALLENGE");
      expect(sessionStage({ role, totpEnabled: true, mfaPassed: true })).toBe("ACTIVE");
    }
  });
  it("lets customers and practitioners without 2FA in", () => {
    expect(sessionStage({ role: "CUSTOMER", totpEnabled: false, mfaPassed: false })).toBe("ACTIVE");
    expect(sessionStage({ role: "PRACTITIONER", totpEnabled: false, mfaPassed: false })).toBe(
      "ACTIVE",
    );
  });
});
