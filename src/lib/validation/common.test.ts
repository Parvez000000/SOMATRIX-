import { describe, expect, it } from "vitest";

import { indianMobile, pinCode } from "./common";

describe("indianMobile", () => {
  it.each([
    ["9876543210", "+919876543210"],
    ["+91 98765 43210", "+919876543210"],
    ["09876543210", "+919876543210"],
    ["91-6000000000", "+916000000000"],
  ])("normalises %s", (input, out) => {
    expect(indianMobile.parse(input)).toBe(out);
  });

  it.each(["5876543210", "987654321", "98765432100", "+1 9876543210", "abcdefghij"])(
    "rejects %s",
    (input) => {
      expect(indianMobile.safeParse(input).success).toBe(false);
    },
  );
});

describe("pinCode", () => {
  it("accepts 6 digits not starting with 0", () => {
    expect(pinCode.parse("110001")).toBe("110001");
    expect(pinCode.safeParse("011001").success).toBe(false);
    expect(pinCode.safeParse("11001").success).toBe(false);
  });
});
