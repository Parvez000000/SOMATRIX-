/**
 * Part 10: every server-side input schema against the attack corpus.
 *
 * For each schema there is a valid base input and the list of its free-text
 * fields. Each attack string is put into each text field in turn: the schema
 * must either refuse it, or return only inert plain text (no control, bidi or
 * zero-width characters) within the field's limit. Every schema must also
 * refuse an unknown field (strict objects), so a smuggled "role" or "price"
 * is never accepted.
 *
 * The repositories read the environment when imported, so a throwaway test
 * environment is set first. Nothing here connects to a database.
 */
import { randomBytes } from "node:crypto";

import { describe, expect, it, vi } from "vitest";
import type { z } from "zod";

import { ATTACK_STRINGS, isInertPlainText } from "../attackCorpus";

vi.hoisted(() => {
  Object.assign(process.env, {
    APP_ENV: "development",
    NODE_ENV: "test",
    APP_URL: "http://localhost:3000",
    DATABASE_URL: "postgresql://unused@localhost:5432/unused",
    SESSION_SECRET: Buffer.alloc(32, 1).toString("base64"),
    FIELD_ENCRYPTION_KEY: Buffer.alloc(32, 2).toString("base64"),
    FIELD_ENCRYPTION_KEY_ID: "corpus",
    PASSWORD_PEPPER: Buffer.alloc(32, 3).toString("base64"),
  });
});

const ID = "0b9d3f0e-2c1a-4d1e-9f00-0a1b2c3d4e5f";
const NOW = new Date("2026-12-12T06:00:00Z");
const DATE = "2026-12-15";

interface Case {
  name: string;
  schema: z.ZodType;
  base: Record<string, unknown>;
  /** Free-text fields with their limit (after sanitising). */
  text: Record<string, number>;
}

async function cases(): Promise<Case[]> {
  const rs = await import("@/server/bookings/requestSchema");
  const vf = await import("@/server/bookings/visitFlow");
  const contact = await import("@/server/repositories/contact");
  const accounts = await import("@/server/repositories/accounts");
  const staff = await import("@/server/repositories/staff");
  const sessions = await import("@/server/repositories/sessions");
  const privacy = await import("@/server/repositories/privacy");
  const cv = await import("@/server/repositories/customerVisits");
  const cr = await import("@/server/repositories/changeRequests");
  const cov = await import("@/server/repositories/coverage");
  const admin = await import("@/server/repositories/adminData");
  const tasks = await import("@/server/repositories/staffTasks");
  const services = await import("@/server/repositories/services");
  const visits = await import("@/server/repositories/visits");
  const pr = await import("@/server/repositories/practitioners");
  const ops = await import("@/server/repositories/bookingOps");
  const cvs = await import("@/server/services/customerVisitService");
  const bs = await import("@/server/services/bookingService");

  const booking = {
    addressLine: "House 12, Lane 3",
    locality: "Lajpat Nagar",
    pinCode: "110024",
    preferredDate: DATE,
    preferredTimeSlot: "MORNING",
    contactName: "Asha Verma",
    contactMobile: "9876543210",
    bookingFor: "SELF",
    patientAgeBand: "AGE_18_59",
    contactConsent: true,
    emergencyAcknowledged: true,
    concernText: "Knee pain",
  };
  const credential = {
    type: "QUALIFICATION",
    title: "BPT",
    issuer: "A University",
    issuedAt: "",
    expiresAt: "",
  };

  return [
    {
      name: "booking request",
      schema: rs.bookingRequestSchema(NOW),
      base: booking,
      text: {
        addressLine: 300,
        locality: 80,
        landmark: 120,
        accessInstructions: 300,
        contactName: 80,
        concernText: 500,
        existingCondition: 300,
        accessibilityNeeds: 300,
      },
    },
    {
      name: "booking for someone else",
      schema: rs.bookingRequestSchema(NOW),
      base: { ...booking, bookingFor: "SOMEONE_ELSE", patientName: "Ravi Verma" },
      text: { patientName: 80 },
    },
    {
      name: "change request",
      schema: rs.changeRequestSchema(NOW),
      base: { type: "RESCHEDULE", newDate: DATE, newTimeSlot: "EVENING" },
      text: {},
    },
    {
      name: "contact message",
      schema: contact.contactMessageSchema,
      base: { name: "Asha Verma", mobile: "9876543210", message: "Hello" },
      text: { name: 80, message: contact.CONTACT_MESSAGE_MAX },
    },
    {
      name: "signup",
      schema: accounts.signupSchema,
      base: {
        name: "Asha Verma",
        email: "asha@example.com",
        password: "x",
        mobile: "9876543210",
        privacyConsent: "yes",
      },
      text: { name: 80, email: 254 },
    },
    {
      name: "login",
      schema: sessions.loginSchema,
      base: { email: "asha@example.com", password: "x" },
      text: { email: 254 },
    },
    {
      name: "staff invitation",
      schema: staff.inviteSchema,
      base: { email: "rep@example.com", name: "Rita Rao", role: "REPRESENTATIVE" },
      text: { email: 254, name: 80 },
    },
    {
      name: "audit filter",
      schema: staff.auditFilterSchema,
      base: {},
      text: { action: 60, targetType: 40 },
    },
    {
      name: "data request",
      schema: privacy.dataRequestSchema,
      base: { type: "CORRECTION", details: "Fix my name" },
      text: { details: privacy.DATA_REQUEST_DETAILS_MAX },
    },
    {
      name: "feedback",
      schema: cv.feedbackSchema,
      base: { rating: "5", comment: "Thank you" },
      text: { comment: cv.FEEDBACK_COMMENT_MAX },
    },
    {
      name: "guest identity",
      schema: cvs.guestIdentitySchema,
      base: { reference: "SOM-ABCDE-FGHJK", mobile: "9876543210" },
      text: { reference: 40, mobile: 20 },
    },
    {
      name: "tracking lookup",
      schema: bs.trackLookupSchema,
      base: { reference: "SOM-ABCDE-FGHJK", mobile: "9876543210" },
      text: { reference: 40, mobile: 20 },
    },
    {
      name: "handle change request",
      schema: cr.handleSchema,
      base: { changeRequestId: ID, decision: "REJECT", note: "" },
      text: { note: 500 },
    },
    {
      name: "waive charge",
      schema: cr.waiveSchema,
      base: { chargeId: ID, reason: "Goodwill", totpCode: "123456" },
      text: { reason: 500 },
    },
    { name: "coverage search", schema: cov.searchSchema, base: {}, text: { q: 80 } },
    {
      name: "concern",
      schema: admin.concernSchema,
      base: {
        slug: "knee-pain",
        label: "Knee pain",
        defaultServiceId: "",
        sortOrder: "0",
        isActive: "true",
      },
      text: { label: 80 },
    },
    {
      name: "staff task",
      schema: tasks.createSchema,
      base: { type: "OTHER", note: "Please call back" },
      text: { bookingReference: 20, note: 1000 },
    },
    {
      name: "service",
      schema: services.createServiceSchema,
      base: {
        slug: "physio",
        name: "Physiotherapy",
        description: "Home visit",
        visibilityRule: "ALWAYS",
        defaultDurationMinutes: 60,
      },
      text: { name: 80, description: 1000 },
    },
    {
      name: "practitioner issue",
      schema: visits.issueSchema,
      base: { kind: "ADDRESS_PROBLEM", note: "Gate locked" },
      text: { note: 1000 },
    },
    {
      name: "visit note",
      schema: visits.noteSchema,
      base: { note: "Went well" },
      text: { note: 2000 },
    },
    {
      name: "complete visit",
      schema: vf.completeVisitSchema,
      base: { outcome: "OTHER", paymentCollected: "no", reason: "x", noPaymentReason: "x" },
      text: {
        reason: vf.REASON_MAX,
        paymentNote: vf.PAYMENT_NOTE_MAX,
        noPaymentReason: vf.NO_PAYMENT_REASON_MAX,
        visitNote: 2000,
        amountRupees: 20,
        collectedAt: 20,
      },
    },
    {
      name: "start visit",
      schema: vf.startVisitSchema,
      base: { suitabilityConfirmed: "yes" },
      text: {},
    },
    {
      name: "practitioner record",
      schema: pr.createSchema,
      base: { userId: ID, displayName: "Dr. Neha Singh" },
      text: { displayName: 80 },
    },
    {
      name: "practitioner profile (admin)",
      schema: pr.adminProfileSchema,
      base: { practitionerId: ID, displayName: "Neha Singh", bio: "" },
      text: { displayName: 80, bio: 1000 },
    },
    {
      name: "practitioner profile (own)",
      schema: pr.ownProfileSchema,
      base: { bio: "" },
      text: { bio: 1000 },
    },
    {
      name: "add credential",
      schema: pr.addCredentialSchema,
      base: { practitionerId: ID, ...credential },
      text: { title: 120, issuer: 120, number: 60 },
    },
    {
      name: "update credential",
      schema: pr.updateCredentialSchema,
      base: { credentialId: ID, ...credential },
      text: { title: 120, issuer: 120, number: 60 },
    },
    {
      name: "service approval",
      schema: pr.approveSchema,
      base: { practitionerId: ID, serviceId: ID, scopeNotes: "" },
      text: { scopeNotes: 500 },
    },
    {
      name: "add pin codes",
      schema: pr.addPinsSchema,
      base: { practitionerId: ID, pinCodes: "110024" },
      text: {},
    },
    { name: "queue filter", schema: ops.queueFilterSchema, base: {}, text: { area: 60 } },
    {
      name: "workflow: log call",
      schema: ops.workflowInputSchema,
      base: { action: "LOG_COMMUNICATION", channel: "CALL", note: "Called" },
      text: { note: 1000 },
    },
    {
      name: "workflow: set fee",
      schema: ops.workflowInputSchema,
      base: { action: "SET_FEE", feeRupees: "1200", note: "" },
      text: { feeRupees: 12, note: 1000 },
    },
    {
      name: "workflow: assign",
      schema: ops.workflowInputSchema,
      base: {
        action: "ASSIGN",
        practitionerId: ID,
        windowDate: DATE,
        windowStart: "09:00",
        windowEnd: "10:00",
      },
      text: { windowDate: 10, windowStart: 5, windowEnd: 5, note: 1000 },
    },
  ];
}

function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value && typeof value === "object") return Object.values(value).flatMap(strings);
  return [];
}

const all = await cases();

describe.each(all)("$name", ({ schema, base, text }) => {
  it("accepts the valid base input", () => {
    const r = schema.safeParse(base);
    expect(r.success, JSON.stringify(r.error?.issues)).toBe(true);
  });

  it("refuses an unknown field", () => {
    expect(schema.safeParse({ ...base, isAdmin: "true" }).success).toBe(false);
    expect(schema.safeParse({ ...base, pricePaise: 0 }).success).toBe(false);
    expect(schema.safeParse({ ...base, [`x${randomBytes(4).toString("hex")}`]: "1" }).success).toBe(
      false,
    );
  });

  it.each(Object.entries(text))(
    "field %s: every attack string is refused or made inert",
    (field, max) => {
      for (const attack of ATTACK_STRINGS) {
        const r = schema.safeParse({ ...base, [field]: attack });
        if (!r.success) continue;
        for (const s of strings(r.data))
          expect(isInertPlainText(s), `${field} <- ${JSON.stringify(attack)}`).toBe(true);
        const out = (r.data as Record<string, unknown>)[field];
        if (typeof out === "string") expect(out.length).toBeLessThanOrEqual(max);
      }
    },
  );

  it.each(Object.entries(text))("field %s: refuses a non-string value", (field) => {
    for (const bad of [{ $gt: "" }, ["a", "b"], 12345]) {
      expect(schema.safeParse({ ...base, [field]: bad }).success).toBe(false);
    }
  });
});

describe("names and places refuse markup and formulas outright", () => {
  it.each([
    "<script>alert(1)</script>",
    '"><img src=x onerror=alert(1)>',
    '=HYPERLINK("x")',
    "{{7*7}}",
  ])("booking contact name / locality refuse %j", async (attack) => {
    const rs = await import("@/server/bookings/requestSchema");
    const base = all[0]!.base;
    expect(rs.bookingRequestSchema(NOW).safeParse({ ...base, contactName: attack }).success).toBe(
      false,
    );
    expect(rs.bookingRequestSchema(NOW).safeParse({ ...base, locality: attack }).success).toBe(
      false,
    );
  });
});
