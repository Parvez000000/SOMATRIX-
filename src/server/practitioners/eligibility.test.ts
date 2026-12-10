import { describe, expect, it } from "vitest";

import { istWallClockToUtc } from "@/lib/utils/time";

import {
  availabilityFor,
  type BookingFacts,
  ineligibleReasons,
  overlaps,
  type PractitionerFacts,
} from "./eligibility";

const SERVICE = "11111111-1111-4111-8111-111111111111";
const NOW = new Date("2026-12-10T06:00:00Z"); // 11:30 IST
const DAY = "2026-12-14"; // a Monday

const booking: BookingFacts = {
  serviceId: SERVICE,
  serviceExcluded: false,
  pinCode: "110017",
  windowStart: istWallClockToUtc(DAY, 10 * 60),
  windowEnd: istWallClockToUtc(DAY, 11 * 60),
  practitionerShareConsentAt: NOW,
};

const good: PractitionerFacts = {
  userStatus: "ACTIVE",
  status: "VERIFIED",
  identityVerifiedAt: NOW,
  displayConsentAt: NOW,
  approvedServiceIds: [SERVICE],
  pinCodes: ["110017"],
  credentials: [
    { isRequired: true, verifiedAt: NOW, expiresAt: "2027-12-31" },
    { isRequired: false, verifiedAt: null, expiresAt: "2020-01-01" },
  ],
  busyWindows: [],
};

const opts = { travelBufferMinutes: 30, now: NOW };

describe("ineligibleReasons", () => {
  it("is empty for a practitioner who meets every rule", () => {
    expect(ineligibleReasons(booking, good, opts)).toEqual([]);
  });

  it.each([
    ["ACCOUNT_NOT_ACTIVE", { userStatus: "SUSPENDED" }],
    ["NOT_VERIFIED", { status: "UNDER_REVIEW" }],
    ["NOT_VERIFIED", { status: "SUSPENDED" }],
    ["IDENTITY_NOT_VERIFIED", { identityVerifiedAt: null }],
    ["NOT_APPROVED_FOR_SERVICE", { approvedServiceIds: [] }],
    ["DOES_NOT_COVER_PIN", { pinCodes: ["110001"] }],
    ["NO_DISPLAY_CONSENT", { displayConsentAt: null }],
    [
      "CREDENTIAL_EXPIRED",
      { credentials: [{ isRequired: true, verifiedAt: NOW, expiresAt: "2026-12-09" }] },
    ],
    [
      "CREDENTIAL_NOT_VERIFIED",
      { credentials: [{ isRequired: true, verifiedAt: null, expiresAt: null }] },
    ],
  ] as const)("reports %s", (reason, change) => {
    expect(ineligibleReasons(booking, { ...good, ...change } as PractitionerFacts, opts)).toEqual([
      reason,
    ]);
  });

  it("blocks a required credential that expires before the visit date", () => {
    const p = {
      ...good,
      credentials: [{ isRequired: true, verifiedAt: NOW, expiresAt: "2026-12-13" }],
    };
    expect(ineligibleReasons(booking, p, opts)).toEqual(["CREDENTIAL_EXPIRED"]);
    // Valid through the visit day itself.
    const onTheDay = { ...p, credentials: [{ ...p.credentials[0]!, expiresAt: DAY }] };
    expect(ineligibleReasons(booking, onTheDay, opts)).toEqual([]);
  });

  it("reports booking-level problems", () => {
    expect(ineligibleReasons({ ...booking, practitionerShareConsentAt: null }, good, opts)).toEqual(
      ["NO_SHARING_CONSENT"],
    );
    expect(ineligibleReasons({ ...booking, serviceId: null }, good, opts)).toEqual([
      "NO_SERVICE_CHOSEN",
    ]);
    expect(ineligibleReasons({ ...booking, serviceExcluded: true }, good, opts)).toEqual([
      "SERVICE_NOT_OFFERED",
    ]);
  });

  it("lists every reason at once", () => {
    const p: PractitionerFacts = {
      ...good,
      userStatus: "SUSPENDED",
      status: "APPLIED",
      approvedServiceIds: [],
      pinCodes: [],
    };
    expect(ineligibleReasons(booking, p, opts)).toEqual([
      "ACCOUNT_NOT_ACTIVE",
      "NOT_VERIFIED",
      "NOT_APPROVED_FOR_SERVICE",
      "DOES_NOT_COVER_PIN",
    ]);
  });

  describe("overlap check uses the arrival window plus the travel buffer", () => {
    const at = (h: number, m = 0) => istWallClockToUtc(DAY, h * 60 + m);
    it.each([
      ["same time", at(10), at(11), true],
      ["ends 20 min before (inside 30 min buffer)", at(8, 40), at(9, 40), true],
      ["ends exactly 30 min before", at(8, 30), at(9, 30), false],
      ["starts 29 min after", at(11, 29), at(12, 29), true],
      ["starts 30 min after", at(11, 30), at(12, 30), false],
      [
        "another day",
        istWallClockToUtc("2026-12-15", 600),
        istWallClockToUtc("2026-12-15", 660),
        false,
      ],
    ])("%s -> %s", (_label, start, end, blocked) => {
      const p = { ...good, busyWindows: [{ start, end }] };
      expect(ineligibleReasons(booking, p, opts).includes("OVERLAPPING_VISIT")).toBe(blocked);
    });

    it("a zero buffer only blocks real overlaps", () => {
      expect(overlaps({ start: at(10), end: at(11) }, { start: at(11), end: at(12) }, 0)).toBe(
        false,
      );
      expect(overlaps({ start: at(10), end: at(11) }, { start: at(10, 59), end: at(12) }, 0)).toBe(
        true,
      );
    });
  });
});

describe("availabilityFor", () => {
  const window = { start: booking.windowStart, end: booking.windowEnd };
  const monday = {
    weekday: 1,
    startMinute: 9 * 60,
    endMinute: 13 * 60,
    validFrom: null,
    validUntil: null,
  };

  it("is NOT_SET with no rules or exceptions", () => {
    expect(availabilityFor(window, [], [])).toBe("NOT_SET");
  });
  it("matches a weekly rule that covers the window", () => {
    expect(availabilityFor(window, [monday], [])).toBe("AVAILABLE");
    expect(availabilityFor(window, [{ ...monday, weekday: 2 }], [])).toBe("UNAVAILABLE");
    expect(availabilityFor(window, [{ ...monday, startMinute: 10 * 60 + 30 }], [])).toBe(
      "UNAVAILABLE",
    );
    expect(availabilityFor(window, [{ ...monday, validUntil: "2026-12-13" }], [])).toBe(
      "UNAVAILABLE",
    );
  });
  it("lets a date exception win", () => {
    const off = { date: DAY, kind: "UNAVAILABLE" as const, startMinute: null, endMinute: null };
    expect(availabilityFor(window, [monday], [off])).toBe("UNAVAILABLE");
    const extra = { date: DAY, kind: "EXTRA_AVAILABLE" as const, startMinute: 600, endMinute: 660 };
    expect(availabilityFor(window, [], [extra])).toBe("AVAILABLE");
  });
});
