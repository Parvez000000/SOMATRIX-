import { describe, expect, it } from "vitest";

import type { BookingStatus } from "@/generated/prisma/enums";

import {
  availableActions,
  findTransition,
  type GuardFacts,
  guardFailures,
  isAllowedTransition,
  TRANSITIONS,
} from "./transitions";

const ALL: BookingStatus[] = [
  "REQUEST_RECEIVED",
  "AWAITING_CUSTOMER_CALL",
  "AVAILABILITY_CHECKED",
  "PRACTITIONER_ASSIGNED",
  "CONFIRMED",
  "VISIT_IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
  "RESCHEDULED",
];

/** The full table, written out by hand: changing the workflow means changing this on purpose. */
const EXPECTED_EDGES = new Set([
  "REQUEST_RECEIVED>AWAITING_CUSTOMER_CALL",
  "AWAITING_CUSTOMER_CALL>AVAILABILITY_CHECKED",
  "AVAILABILITY_CHECKED>PRACTITIONER_ASSIGNED",
  "PRACTITIONER_ASSIGNED>PRACTITIONER_ASSIGNED",
  "CONFIRMED>PRACTITIONER_ASSIGNED",
  "PRACTITIONER_ASSIGNED>CONFIRMED",
  "CONFIRMED>VISIT_IN_PROGRESS",
  "VISIT_IN_PROGRESS>COMPLETED",
  "AVAILABILITY_CHECKED>RESCHEDULED",
  "PRACTITIONER_ASSIGNED>RESCHEDULED",
  "CONFIRMED>RESCHEDULED",
  "RESCHEDULED>AVAILABILITY_CHECKED",
  "REQUEST_RECEIVED>CANCELLED",
  "AWAITING_CUSTOMER_CALL>CANCELLED",
  "AVAILABILITY_CHECKED>CANCELLED",
  "PRACTITIONER_ASSIGNED>CANCELLED",
  "CONFIRMED>CANCELLED",
  "VISIT_IN_PROGRESS>CANCELLED",
  "RESCHEDULED>CANCELLED",
]);

const facts = (over: Partial<GuardFacts> = {}): GuardFacts => ({
  status: "REQUEST_RECEIVED",
  serviceId: "svc",
  pinCovered: true,
  practitionerShareConsentAt: new Date(),
  assignedPractitionerId: null,
  quotedFeePaise: null,
  arrivalWindowStart: null,
  arrivalWindowEnd: null,
  customerAcceptedAt: null,
  customerAcceptedPractitionerId: null,
  ...over,
});

const ready = (over: Partial<GuardFacts> = {}) =>
  facts({
    status: "PRACTITIONER_ASSIGNED",
    assignedPractitionerId: "p1",
    quotedFeePaise: 120000,
    arrivalWindowStart: new Date(),
    arrivalWindowEnd: new Date(),
    customerAcceptedAt: new Date(),
    customerAcceptedPractitionerId: "p1",
    ...over,
  });

describe("transition table", () => {
  it("allows exactly the edges in the brief and rejects every other pair", () => {
    for (const from of ALL) {
      for (const to of ALL) {
        expect(isAllowedTransition(from, to), `${from} -> ${to}`).toBe(
          EXPECTED_EDGES.has(`${from}>${to}`),
        );
      }
    }
    expect(new Set(TRANSITIONS.map((t) => `${t.from}>${t.to}`))).toEqual(EXPECTED_EDGES);
  });

  it("never leaves Completed or Cancelled", () => {
    for (const t of TRANSITIONS) expect(["COMPLETED", "CANCELLED"]).not.toContain(t.from);
  });

  it("rejects illegal jumps", () => {
    expect(findTransition("CONFIRM", "REQUEST_RECEIVED")).toBeNull();
    expect(findTransition("ASSIGN", "AWAITING_CUSTOMER_CALL")).toBeNull();
    expect(findTransition("MARK_RESCHEDULED", "REQUEST_RECEIVED")).toBeNull();
    expect(findTransition("CANCEL", "COMPLETED")).toBeNull();
    expect(findTransition("CANCEL", "CANCELLED")).toBeNull();
    expect(guardFailures("CONFIRM", ready({ status: "AVAILABILITY_CHECKED" }))).toEqual([
      "WRONG_STATUS",
    ]);
  });
});

describe("guards", () => {
  it("CONFIRMED needs practitioner, consent, fee, window and acceptance", () => {
    expect(guardFailures("CONFIRM", ready())).toEqual([]);
    expect(guardFailures("CONFIRM", ready({ assignedPractitionerId: null }))).toEqual(
      expect.arrayContaining(["NO_PRACTITIONER", "NO_ACCEPTANCE"]),
    );
    expect(guardFailures("CONFIRM", ready({ practitionerShareConsentAt: null }))).toEqual([
      "NO_SHARING_CONSENT",
    ]);
    expect(guardFailures("CONFIRM", ready({ quotedFeePaise: null }))).toEqual(["NO_FEE"]);
    expect(guardFailures("CONFIRM", ready({ quotedFeePaise: 0 }))).toEqual(["NO_FEE"]);
    expect(guardFailures("CONFIRM", ready({ arrivalWindowEnd: null }))).toEqual(["NO_WINDOW"]);
    expect(guardFailures("CONFIRM", ready({ customerAcceptedAt: null }))).toEqual([
      "NO_ACCEPTANCE",
    ]);
  });

  it("acceptance of another practitioner does not count after re-assignment", () => {
    expect(guardFailures("CONFIRM", ready({ customerAcceptedPractitionerId: "p0" }))).toEqual([
      "NO_ACCEPTANCE",
    ]);
  });

  it("assignment needs a service and the sharing consent", () => {
    const f = facts({ status: "AVAILABILITY_CHECKED" });
    expect(guardFailures("ASSIGN", f)).toEqual([]);
    expect(guardFailures("ASSIGN", { ...f, practitionerShareConsentAt: null })).toEqual([
      "NO_SHARING_CONSENT",
    ]);
    expect(guardFailures("ASSIGN", { ...f, serviceId: null })).toEqual(["NO_SERVICE"]);
  });

  it("availability checked needs a service and covered pin code", () => {
    const f = facts({ status: "AWAITING_CUSTOMER_CALL" });
    expect(guardFailures("MARK_AVAILABILITY_CHECKED", f)).toEqual([]);
    expect(guardFailures("MARK_AVAILABILITY_CHECKED", { ...f, pinCovered: false })).toEqual([
      "PIN_NOT_COVERED",
    ]);
  });

  it("consent can be recorded once", () => {
    expect(guardFailures("RECORD_CONSENT", facts())).toEqual(["CONSENT_ALREADY_RECORDED"]);
    expect(guardFailures("RECORD_CONSENT", facts({ practitionerShareConsentAt: null }))).toEqual(
      [],
    );
  });

  it("the fee can be set only before confirmation", () => {
    expect(guardFailures("SET_FEE", facts({ status: "REQUEST_RECEIVED" }))).toEqual([
      "WRONG_STATUS",
    ]);
    expect(guardFailures("SET_FEE", facts({ status: "CONFIRMED" }))).toEqual(["WRONG_STATUS"]);
    expect(guardFailures("SET_FEE", facts({ status: "AWAITING_CUSTOMER_CALL" }))).toEqual([]);
  });
});

describe("available actions", () => {
  const names = (f: GuardFacts) => availableActions(f).map((a) => a.action);

  it("offers only valid next actions for each status", () => {
    expect(names(facts({ status: "REQUEST_RECEIVED" }))).toEqual([
      "CLAIM",
      "LOG_COMMUNICATION",
      "SET_SERVICE",
      "CANCEL",
    ]);
    expect(names(facts({ status: "COMPLETED" }))).toEqual(["LOG_COMMUNICATION"]);
    expect(names(facts({ status: "CANCELLED" }))).toEqual(["LOG_COMMUNICATION"]);
    expect(names(ready())).toContain("CONFIRM");
    expect(names(ready())).not.toContain("RECORD_ACCEPTANCE");
    expect(names(ready({ customerAcceptedAt: null }))).toContain("RECORD_ACCEPTANCE");
  });

  it("shows what still blocks an action", () => {
    const confirm = availableActions(ready({ customerAcceptedAt: null })).find(
      (a) => a.action === "CONFIRM",
    );
    expect(confirm?.blockedBy).toEqual(["NO_ACCEPTANCE"]);
  });
});
