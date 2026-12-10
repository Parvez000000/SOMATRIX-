/**
 * Field-level encryption for sensitive data at rest (CLAUDE.md security rule 10).
 *
 * AES-256-GCM, a fresh random 96-bit IV per value, and a 128-bit auth tag.
 * The key id travels with the ciphertext so old data can still be decrypted
 * after the current key is rotated. A `context` string (for example
 * "Booking.addressLine") is bound in as additional authenticated data, so a
 * ciphertext copied into a different field fails to decrypt.
 *
 * Stored format (ASCII, safe for a text column):
 *   v1.<keyId>.<iv base64url>.<tag base64url>.<ciphertext base64url>
 *
 * This module is pure (no env access) so it can be unit tested. Server code
 * uses the env-bound instance in ./fieldCipher.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const VERSION = "v1";
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;
const KEY_ID_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;
const B64URL = /^[A-Za-z0-9_-]*$/;

export interface FieldKey {
  id: string;
  key: Buffer;
}

export interface Keyring {
  /** Used for every new encryption. */
  current: FieldKey;
  /** Retired keys, used only to decrypt existing data. */
  old?: readonly FieldKey[];
}

/** Thrown for any decryption problem. The message never includes data. */
export class DecryptionError extends Error {
  constructor(reason: string) {
    super(`Could not decrypt field: ${reason}`);
    this.name = "DecryptionError";
  }
}

export interface FieldCipher {
  encrypt(plaintext: string, context: string): string;
  decrypt(stored: string, context: string): string;
  encryptOptional(plaintext: string | null | undefined, context: string): string | null;
  decryptOptional(stored: string | null | undefined, context: string): string | null;
  /** The key id a stored value was encrypted with, or null if the value is malformed. */
  keyIdOf(stored: string): string | null;
  /** True when the value was encrypted with a key other than the current one. */
  needsRotation(stored: string): boolean;
}

function validateKey(k: FieldKey): void {
  if (!KEY_ID_PATTERN.test(k.id)) throw new Error("Invalid encryption key id");
  if (k.key.length !== KEY_BYTES) throw new Error("Encryption keys must be 32 bytes");
}

function aad(keyId: string, context: string): Buffer {
  return Buffer.from(`somatrix:${VERSION}:${keyId}:${context}`, "utf8");
}

export function createFieldCipher(keyring: Keyring): FieldCipher {
  const keys = new Map<string, Buffer>();
  for (const k of [keyring.current, ...(keyring.old ?? [])]) {
    validateKey(k);
    if (keys.has(k.id)) throw new Error("Duplicate encryption key id");
    keys.set(k.id, Buffer.from(k.key));
  }
  const currentId = keyring.current.id;

  function requireContext(context: string): void {
    if (!context) throw new Error("Encryption context is required");
  }

  function encrypt(plaintext: string, context: string): string {
    requireContext(context);
    const key = keys.get(currentId)!;
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
    cipher.setAAD(aad(currentId, context));
    const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    return [
      VERSION,
      currentId,
      iv.toString("base64url"),
      tag.toString("base64url"),
      ct.toString("base64url"),
    ].join(".");
  }

  function parse(stored: string) {
    const parts = stored.split(".");
    if (parts.length !== 5) return null;
    const [version, keyId, iv, tag, ct] = parts as [string, string, string, string, string];
    if (version !== VERSION || !KEY_ID_PATTERN.test(keyId)) return null;
    if (![iv, tag, ct].every((p) => B64URL.test(p))) return null;
    const ivBuf = Buffer.from(iv, "base64url");
    const tagBuf = Buffer.from(tag, "base64url");
    if (ivBuf.length !== IV_BYTES || tagBuf.length !== TAG_BYTES) return null;
    return { keyId, iv: ivBuf, tag: tagBuf, ct: Buffer.from(ct, "base64url") };
  }

  function decrypt(stored: string, context: string): string {
    requireContext(context);
    const parsed = parse(stored);
    if (!parsed) throw new DecryptionError("malformed value");
    const key = keys.get(parsed.keyId);
    if (!key) throw new DecryptionError("unknown key id");
    try {
      const decipher = createDecipheriv(ALGORITHM, key, parsed.iv, { authTagLength: TAG_BYTES });
      decipher.setAAD(aad(parsed.keyId, context));
      decipher.setAuthTag(parsed.tag);
      return Buffer.concat([decipher.update(parsed.ct), decipher.final()]).toString("utf8");
    } catch {
      throw new DecryptionError("authentication failed");
    }
  }

  return {
    encrypt,
    decrypt,
    encryptOptional: (p, c) => (p === null || p === undefined || p === "" ? null : encrypt(p, c)),
    decryptOptional: (s, c) => (s === null || s === undefined ? null : decrypt(s, c)),
    keyIdOf: (s) => parse(s)?.keyId ?? null,
    needsRotation: (s) => parse(s)?.keyId !== currentId,
  };
}
