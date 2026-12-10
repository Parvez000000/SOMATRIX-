import { generate } from "otplib";
import { describe, expect, it } from "vitest";

import { generateRecoveryCodes, hashRecoveryCode, normaliseRecoveryCode } from "./recoveryCodes";
import { generateTotpSecret, totpUri, verifyTotp } from "./totp";

const now = new Date("2026-12-10T10:00:00Z");
const epoch = Math.floor(now.getTime() / 1000);

describe("TOTP", () => {
  it("accepts the current code and returns its time step", async () => {
    const secret = generateTotpSecret();
    const code = await generate({ secret, epoch });
    expect(await verifyTotp(secret, code, { now })).toBe(Math.floor(epoch / 30));
    expect(
      await verifyTotp(secret, `${code.slice(0, 3)} ${code.slice(3)}`, { now }),
    ).not.toBeNull();
  });

  it("rejects a replayed code (time step already used)", async () => {
    const secret = generateTotpSecret();
    const code = await generate({ secret, epoch });
    const step = await verifyTotp(secret, code, { now });
    expect(step).not.toBeNull();
    expect(await verifyTotp(secret, code, { now, afterTimeStep: step })).toBeNull();
  });

  it("rejects wrong, old and malformed codes", async () => {
    const secret = generateTotpSecret();
    const old = await generate({ secret, epoch: epoch - 300 });
    expect(await verifyTotp(secret, old, { now })).toBeNull();
    expect(await verifyTotp(secret, "12345", { now })).toBeNull();
    expect(await verifyTotp(secret, "abcdef", { now })).toBeNull();
  });

  it("builds an otpauth URI", () => {
    expect(totpUri(generateTotpSecret(), "a@b.in", "SOMATRIX")).toMatch(/^otpauth:\/\/totp\//);
  });
});

describe("recovery codes", () => {
  it("generates 10 distinct XXXXX-XXXXX codes", () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const c of codes) expect(c).toMatch(/^[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/);
  });

  it("normalises what people type and hashes with a key", () => {
    expect(normaliseRecoveryCode("abcde-fghjk")).toBe("ABCDEFGHJK");
    expect(normaliseRecoveryCode("o0iL1 23456")).toBe("0011123456");
    expect(normaliseRecoveryCode("short")).toBeNull();
    const h1 = hashRecoveryCode("ABCDEFGHJK", "k".repeat(32));
    expect(h1).not.toContain("ABCDE");
    expect(hashRecoveryCode("ABCDEFGHJK", "j".repeat(32))).not.toBe(h1);
  });
});
