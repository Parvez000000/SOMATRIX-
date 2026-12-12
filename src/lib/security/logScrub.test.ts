import { describe, expect, it } from "vitest";

import { describeError, installLogScrubbing, scrubLogArgs } from "./logScrub";

const PERSONAL = "Flat 12, Lajpat Nagar, +919876543210, knee pain";

describe("log scrubbing (Part 12)", () => {
  it("drops an error's message but keeps its class, code and stack frames", () => {
    const err = Object.assign(
      new Error(`Invalid prisma.booking.create() invocation:\n${PERSONAL}`),
      {
        code: "P2002",
        name: "PrismaClientKnownRequestError",
      },
    );
    const out = describeError(err);
    expect(out).not.toContain(PERSONAL);
    expect(out).not.toContain("invocation");
    expect(out).toContain("PrismaClientKnownRequestError");
    expect(out).toContain("code=P2002");
    expect(out).toMatch(/\n\s+at\s/);
  });

  it("leaves plain strings alone and scrubs error-like objects", () => {
    const [a, b] = scrubLogArgs([
      "[action] ValidationError request=abc",
      { message: PERSONAL, stack: `Error: ${PERSONAL}\n    at x (y.js:1:1)`, code: "E1" },
    ]);
    expect(a).toBe("[action] ValidationError request=abc");
    expect(String(b)).not.toContain(PERSONAL);
    expect(String(b)).toContain("code=E1");
  });

  it("wraps a console so errors are scrubbed before printing", () => {
    const seen: unknown[][] = [];
    const fake = {
      error: (...a: unknown[]) => seen.push(a),
      warn: (...a: unknown[]) => seen.push(a),
    };
    installLogScrubbing(fake);
    fake.error("prefix", new Error(PERSONAL));
    fake.warn(new TypeError(PERSONAL));
    expect(JSON.stringify(seen)).not.toContain("Lajpat");
    expect(JSON.stringify(seen)).toContain("TypeError");
  });
});
