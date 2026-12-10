import { describe, expect, it } from "vitest";

import { checkPassword } from "./passwordPolicy";

describe("password policy", () => {
  it("needs 10 to 128 characters", () => {
    expect(checkPassword("Short1!")).toBe("TOO_SHORT");
    expect(checkPassword("a".repeat(129))).toBe("TOO_LONG");
    expect(checkPassword("calm river morning")).toBeNull();
    expect(checkPassword("x".repeat(9) + "€")).not.toBe("TOO_SHORT");
  });

  it("rejects very common passwords and simple variations", () => {
    for (const p of [
      "password123",
      "1234567890",
      "qwertyuiop",
      "Password2024!",
      "iloveyou12",
      "aaaaaaaaaaaa",
      "passwordpassword",
      "somatrix2026",
    ]) {
      expect(checkPassword(p), p).toBe("TOO_COMMON");
    }
  });

  it("rejects the account's own email or name", () => {
    expect(checkPassword("anita.sharma@example.in", { email: "anita.sharma@example.in" })).toBe(
      "PERSONAL",
    );
    expect(checkPassword("anitasharma99", { email: "anitasharma@example.in" })).toBe("PERSONAL");
    expect(checkPassword("Anita Sharma 1", { name: "Anita Sharma" })).toBe("PERSONAL");
  });
});
