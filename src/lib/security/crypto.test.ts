import { randomBytes } from "node:crypto";

import { describe, expect, it } from "vitest";

import { createFieldCipher, DecryptionError } from "./crypto";

const k1 = { id: "k1", key: randomBytes(32) };
const k2 = { id: "k2", key: randomBytes(32) };
const CTX = "Booking.addressLine";

describe("field cipher (AES-256-GCM)", () => {
  const cipher = createFieldCipher({ current: k1 });

  it("round-trips text, including Hindi and empty strings", () => {
    for (const text of ["Flat 4B, Sector 21", "दिल्ली", "", "x".repeat(5000)]) {
      expect(cipher.decrypt(cipher.encrypt(text, CTX), CTX)).toBe(text);
    }
  });

  it("uses a fresh IV every time and never contains the plaintext", () => {
    const a = cipher.encrypt("same text", CTX);
    const b = cipher.encrypt("same text", CTX);
    expect(a).not.toBe(b);
    expect(a.split(".")[2]).not.toBe(b.split(".")[2]);
    expect(a).not.toContain("same");
    expect(a.startsWith("v1.k1.")).toBe(true);
    expect(a.split(".")).toHaveLength(5);
  });

  it("rejects tampered ciphertext, tag or iv", () => {
    const stored = cipher.encrypt("secret address", CTX);
    const parts = stored.split(".");
    for (const index of [2, 3, 4]) {
      const p = [...parts];
      const buf = Buffer.from(p[index]!, "base64url");
      buf[0] = buf[0]! ^ 0xff;
      p[index] = buf.toString("base64url");
      expect(() => cipher.decrypt(p.join("."), CTX)).toThrow(DecryptionError);
    }
  });

  it("binds the context: a value moved to another field does not decrypt", () => {
    const stored = cipher.encrypt("secret", CTX);
    expect(() => cipher.decrypt(stored, "Booking.landmark")).toThrow(DecryptionError);
  });

  it("rejects a value whose key id was swapped", () => {
    const both = createFieldCipher({ current: k1, old: [k2] });
    const stored = both.encrypt("secret", CTX).replace(/^v1\.k1\./, "v1.k2.");
    expect(() => both.decrypt(stored, CTX)).toThrow(DecryptionError);
  });

  it("rejects malformed values and unknown keys without leaking data", () => {
    for (const bad of ["", "plain text", "v2.k1.a.b.c", "v1.k1.!!.b.c", "v1.k1.a.b"]) {
      expect(() => cipher.decrypt(bad, CTX)).toThrow(DecryptionError);
    }
    const other = createFieldCipher({ current: k2 }).encrypt("secret", CTX);
    expect(() => cipher.decrypt(other, CTX)).toThrow(/unknown key id/);
    try {
      cipher.decrypt(other, CTX);
    } catch (e) {
      expect((e as Error).message).not.toContain("secret");
    }
  });

  it("supports rotation: new key encrypts, old key still decrypts", () => {
    const before = createFieldCipher({ current: k1 });
    const oldValue = before.encrypt("old address", CTX);
    const after = createFieldCipher({ current: k2, old: [k1] });
    expect(after.decrypt(oldValue, CTX)).toBe("old address");
    expect(after.needsRotation(oldValue)).toBe(true);
    const fresh = after.encrypt("new address", CTX);
    expect(after.keyIdOf(fresh)).toBe("k2");
    expect(after.needsRotation(fresh)).toBe(false);
    // Once the old key is removed, old data can no longer be read.
    expect(() => createFieldCipher({ current: k2 }).decrypt(oldValue, CTX)).toThrow(
      DecryptionError,
    );
  });

  it("handles optional values", () => {
    expect(cipher.encryptOptional(null, CTX)).toBeNull();
    expect(cipher.encryptOptional("", CTX)).toBeNull();
    expect(cipher.decryptOptional(null, CTX)).toBeNull();
    expect(cipher.decryptOptional(cipher.encryptOptional("x", CTX), CTX)).toBe("x");
  });

  it("validates keys and context", () => {
    expect(() => createFieldCipher({ current: { id: "k1", key: randomBytes(16) } })).toThrow();
    expect(() => createFieldCipher({ current: { id: "bad id", key: randomBytes(32) } })).toThrow();
    expect(() => createFieldCipher({ current: k1, old: [{ ...k2, id: "k1" }] })).toThrow();
    expect(() => cipher.encrypt("x", "")).toThrow();
  });
});
