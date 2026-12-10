import { describe, expect, it } from "vitest";

import { hashPassword, verifyPassword } from "./password";

const pepper = "p".repeat(32);

describe("password hashing", () => {
  it("uses argon2id and verifies only the right password and pepper", async () => {
    const h = await hashPassword("correct horse battery", pepper);
    expect(h.startsWith("$argon2id$")).toBe(true);
    expect(h).not.toContain("correct horse");
    expect(await verifyPassword(h, "correct horse battery", pepper)).toBe(true);
    expect(await verifyPassword(h, "wrong password!!", pepper)).toBe(false);
    expect(await verifyPassword(h, "correct horse battery", "q".repeat(32))).toBe(false);
    expect(await verifyPassword("not a hash", "x", pepper)).toBe(false);
  });
});
