import { describe, expect, it } from "vitest";

import type { ReceiptDTO } from "@/server/dto/customerVisit";

import { receiptPdfLines, receiptRows } from "./receiptDocument";
import { receiptAvailable } from "./receiptRules";

const paid = { amountPaise: 120000, method: "UPI", collectedAt: new Date() };

describe("receipt rules", () => {
  it("needs Completed, service provided and a recorded payment", () => {
    expect(
      receiptAvailable({ status: "COMPLETED", visitOutcome: "SERVICE_PROVIDED", payment: paid }),
    ).toBe(true);
    expect(
      receiptAvailable({ status: "CONFIRMED", visitOutcome: "SERVICE_PROVIDED", payment: paid }),
    ).toBe(false);
    expect(
      receiptAvailable({
        status: "COMPLETED",
        visitOutcome: "CUSTOMER_UNAVAILABLE",
        payment: paid,
      }),
    ).toBe(false);
    expect(
      receiptAvailable({ status: "COMPLETED", visitOutcome: "SERVICE_PROVIDED", payment: null }),
    ).toBe(false);
    expect(
      receiptAvailable({
        status: "COMPLETED",
        visitOutcome: "SERVICE_PROVIDED",
        payment: { amountPaise: 0, method: null, collectedAt: null },
      }),
    ).toBe(false);
  });
});

describe("receipt wording", () => {
  const r: ReceiptDTO = {
    bookingId: "11111111-1111-4111-8111-111111111111",
    reference: "SOM-ABCDE-12345",
    visitDate: new Date("2026-12-12T06:00:00Z"),
    serviceName: "Physiotherapy home visit",
    practitioner: {
      displayName: "Test Practitioner",
      credentials: [
        {
          type: "REGISTRATION",
          title: "Registered physiotherapist",
          issuer: "Council",
          number: "R-1",
        },
      ],
    },
    amountPaise: 120000,
    paymentMethod: "CASH",
    collectedAt: new Date("2026-12-12T07:00:00Z"),
  };
  const business = {
    name: "SOMATRIX",
    legalName: "Legal (NEEDS CONFIRMATION)",
    address: "Address (NEEDS CONFIRMATION)",
    gst: "GST (NEEDS CONFIRMATION)",
    phone: "Phone",
    email: "Email",
  };

  it("includes travel in the fee and never as a separate line", () => {
    const rows = Object.fromEntries(receiptRows(r));
    expect(rows["Amount paid"]).toMatch(/1,200 \(travel included\)$/);
    expect(rows["Visit date"]).toBe("Saturday, 12 December 2026");
    expect(receiptRows(r).some(([label]) => /travel/i.test(label))).toBe(false);
  });

  it("marks the business details and GST as unconfirmed in the PDF", () => {
    const text = receiptPdfLines(r, business)
      .map((l) => l.text)
      .join("\n");
    expect(text).toContain("SOM-ABCDE-12345");
    expect(text).toContain("Registered physiotherapist, Council, No. R-1");
    expect(text).toContain("GST (NEEDS CONFIRMATION)");
    expect(text).toContain("not a tax invoice");
  });
});
