import { describe, expect, it } from "vitest";

import { generateToken, hashToken, tokenMatchesHash } from "./tokens";

describe("tokens", () => {
  it("are 256-bit, random, and verified only against their own hash", () => {
    const t = generateToken();
    expect(Buffer.from(t, "base64url")).toHaveLength(32);
    expect(generateToken()).not.toBe(t);
    expect(hashToken(t)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(t)).not.toContain(t);
    expect(tokenMatchesHash(t, hashToken(t))).toBe(true);
    expect(tokenMatchesHash(generateToken(), hashToken(t))).toBe(false);
    expect(tokenMatchesHash(t, "abc")).toBe(false);
  });
});
