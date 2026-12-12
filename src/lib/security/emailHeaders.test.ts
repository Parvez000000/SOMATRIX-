import { describe, expect, it } from "vitest";

import { assertSafeEmailHeaders, UnsafeEmailError } from "./emailHeaders";

describe("email header injection guard (Part 10)", () => {
  const base = { to: "asha@example.com", subject: "Reset your SOMATRIX password", text: "x" };

  it("accepts a single address and a one-line subject", () => {
    expect(() => assertSafeEmailHeaders(base)).not.toThrow();
  });

  it.each([
    "asha@example.com\r\nBcc: victim@example.com",
    "asha@example.com, victim@example.com",
    "Asha <asha@example.com>",
    "asha@example.com\u0000",
    "not-an-address",
  ])("refuses the recipient %j", (to) => {
    expect(() => assertSafeEmailHeaders({ ...base, to })).toThrow(UnsafeEmailError);
  });

  it.each(["Hi\r\nBcc: victim@example.com", "Hi\nX-Injected: 1", "Hi\u2028there", "x".repeat(201)])(
    "refuses the subject %j",
    (subject) => {
      expect(() => assertSafeEmailHeaders({ ...base, subject })).toThrow(UnsafeEmailError);
    },
  );
});
