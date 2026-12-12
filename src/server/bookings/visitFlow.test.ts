import { describe, expect, it } from "vitest";

import {
  checkTime,
  completeLimit,
  completeVisitSchema,
  mapsSearchUrl,
  parseIstDateTime,
  planCompletion,
  startLimit,
} from "./visitFlow";

const S = { startVisitMinutesBefore: 60, startVisitHoursAfter: 2, completeVisitHoursAfter: 24 };
const MIN = 60_000;
const H = 60 * MIN;
// 10:00 to 11:00 India time on 1 Feb 2027.
const start = new Date("2027-02-01T04:30:00Z");
const end = new Date("2027-02-01T05:30:00Z");

describe("start time limit", () => {
  const limit = startLimit({ start, end }, S);
  it("opens 60 minutes before the window and closes 2 hours after it ends", () => {
    expect(checkTime(limit, new Date(start.getTime() - 61 * MIN))).toBe("TOO_EARLY");
    expect(checkTime(limit, new Date(start.getTime() - 60 * MIN))).toBe("OK");
    expect(checkTime(limit, new Date(end.getTime() + 2 * H))).toBe("OK");
    expect(checkTime(limit, new Date(end.getTime() + 2 * H + 1))).toBe("TOO_LATE");
  });
  it("follows the settings", () => {
    const l = startLimit({ start, end }, { ...S, startVisitMinutesBefore: 0 });
    expect(checkTime(l, new Date(start.getTime() - 1))).toBe("TOO_EARLY");
  });
});

describe("complete time limit", () => {
  const started = new Date(start.getTime() + 5 * MIN);
  const limit = completeLimit({ end }, started, S);
  it("runs from the start of the visit until 24 hours after the window ends", () => {
    expect(checkTime(limit, new Date(started.getTime() - 1))).toBe("TOO_EARLY");
    expect(checkTime(limit, new Date(end.getTime() + 24 * H))).toBe("OK");
    expect(checkTime(limit, new Date(end.getTime() + 24 * H + 1))).toBe("TOO_LATE");
  });
});

describe("planCompletion", () => {
  const SVC = "11111111-1111-4111-8111-111111111111";
  const OTHER = "22222222-2222-4222-8222-222222222222";
  const ctx = {
    approvedServiceIds: [SVC],
    visitStartedAt: start,
    now: new Date(start.getTime() + 50 * MIN),
    visitNotesEnabled: false,
  };
  const parse = (o: Record<string, string>) => completeVisitSchema.parse(o);
  const paid = {
    paymentCollected: "yes",
    amountRupees: "1,200",
    method: "UPI",
    collectedAt: "2027-02-01T10:45",
  };

  it("accepts a provided service with a payment, converting rupees to paise", () => {
    const r = planCompletion(
      parse({
        outcome: "SERVICE_PROVIDED",
        deliveredServiceId: SVC,
        ...paid,
        paymentNote: "UPI ref 42",
      }),
      ctx,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.plan.payment).toEqual({
      collected: true,
      amountPaise: 120_000,
      method: "UPI",
      collectedAt: new Date("2027-02-01T05:15:00Z"),
      note: "UPI ref 42",
    });
    expect(r.plan.deliveredServiceId).toBe(SVC);
  });

  it("rejects a service the practitioner is not approved for", () => {
    const r = planCompletion(
      parse({ outcome: "SERVICE_PROVIDED", deliveredServiceId: OTHER, ...paid }),
      ctx,
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.map((e) => e.field)).toContain("deliveredServiceId");
  });

  it("needs a service for 'service provided' and refuses one for other outcomes", () => {
    const a = planCompletion(parse({ outcome: "SERVICE_PROVIDED", ...paid }), ctx);
    expect(a.ok).toBe(false);
    const b = planCompletion(
      parse({
        outcome: "CUSTOMER_UNAVAILABLE",
        deliveredServiceId: SVC,
        paymentCollected: "no",
        noPaymentReason: "Nobody home",
      }),
      ctx,
    );
    expect(b.ok).toBe(false);
  });

  it("needs a reason for 'not suitable' and 'other'", () => {
    for (const outcome of ["NOT_SUITABLE_REFERRED", "OTHER"]) {
      const r = planCompletion(
        parse({ outcome, paymentCollected: "no", noPaymentReason: "Not treated" }),
        ctx,
      );
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.errors.map((e) => e.field)).toContain("reason");
    }
    const ok = planCompletion(
      parse({
        outcome: "NOT_SUITABLE_REFERRED",
        reason: "Referred to a hospital",
        paymentCollected: "no",
        noPaymentReason: "Not treated",
      }),
      ctx,
    );
    expect(ok.ok).toBe(true);
  });

  it("needs a reason when no payment was collected, and no payment details", () => {
    const a = planCompletion(
      parse({ outcome: "CUSTOMER_UNAVAILABLE", paymentCollected: "no" }),
      ctx,
    );
    expect(a.ok).toBe(false);
    const b = planCompletion(
      parse({
        outcome: "CUSTOMER_UNAVAILABLE",
        paymentCollected: "no",
        noPaymentReason: "Nobody home",
        amountRupees: "100",
      }),
      ctx,
    );
    expect(b.ok).toBe(false);
    const c = planCompletion(
      parse({
        outcome: "CUSTOMER_UNAVAILABLE",
        paymentCollected: "no",
        noPaymentReason: "Nobody home",
      }),
      ctx,
    );
    expect(c.ok && c.plan.payment).toEqual({ collected: false, reason: "Nobody home" });
  });

  it("refuses letters in the amount and time fields at the schema", () => {
    expect(
      completeVisitSchema.safeParse({
        outcome: "OTHER",
        paymentCollected: "yes",
        amountRupees: "abc",
      }).success,
    ).toBe(false);
    expect(
      completeVisitSchema.safeParse({
        outcome: "OTHER",
        paymentCollected: "yes",
        collectedAt: "yesterday",
      }).success,
    ).toBe(false);
  });

  it("checks the amount, method and time of a payment", () => {
    const base = { outcome: "SERVICE_PROVIDED", deliveredServiceId: SVC };
    for (const bad of [
      { ...paid, amountRupees: "0" },
      { ...paid, amountRupees: "abc" },
      { ...paid, amountRupees: "200000" },
      { ...paid, method: undefined },
      { ...paid, collectedAt: "2027-02-01T23:00" }, // in the future
      { ...paid, collectedAt: "2027-01-31T10:00" }, // before the visit started
      { ...paid, collectedAt: "yesterday" },
    ]) {
      const input = Object.fromEntries(
        Object.entries({ ...base, ...bad }).filter(([, v]) => v !== undefined),
      );
      // Characters an amount or a time cannot have are refused by the schema (Part 10).
      const parsed = completeVisitSchema.safeParse(input);
      if (!parsed.success) continue;
      expect(planCompletion(parsed.data, ctx).ok).toBe(false);
    }
  });

  it("refuses a visit note when notes are off and keeps it when on", () => {
    const input = parse({
      outcome: "SERVICE_PROVIDED",
      deliveredServiceId: SVC,
      ...paid,
      visitNote: "Knee exercises shown",
    });
    expect(planCompletion(input, ctx).ok).toBe(false);
    const on = planCompletion(input, { ...ctx, visitNotesEnabled: true });
    expect(on.ok && on.plan.visitNote).toBe("Knee exercises shown");
  });

  it("rejects unknown fields and card-like extras", () => {
    expect(
      completeVisitSchema.safeParse({
        outcome: "OTHER",
        paymentCollected: "no",
        cardNumber: "4111",
      }).success,
    ).toBe(false);
  });
});

describe("parseIstDateTime", () => {
  it("reads India time", () => {
    expect(parseIstDateTime("2027-02-01T10:00")).toEqual(new Date("2027-02-01T04:30:00Z"));
    expect(parseIstDateTime("2027-02-01 10:00")).toBeNull();
    expect(parseIstDateTime("2027-02-01T24:00")).toBeNull();
  });
});

describe("mapsSearchUrl", () => {
  it("is a plain https maps search with the address encoded", () => {
    const url = new URL(
      mapsSearchUrl({
        addressLine: "House 12,\nTest Street & Co",
        locality: "Lajpat Nagar",
        pinCode: "110024",
      }),
    );
    expect(url.protocol).toBe("https:");
    expect(url.hostname).toBe("www.google.com");
    expect(url.searchParams.get("query")).toBe("House 12, Test Street & Co, Lajpat Nagar, 110024");
    expect(url.toString()).not.toContain("embed");
  });
});
