/**
 * Private file storage for practitioner credential documents and photos.
 *
 *  - Private bucket only (src/lib/providers/storage.ts). Nothing is served
 *    from /public and nothing is ever publicly readable.
 *  - Object names are random (128 bits) with the detected extension. The
 *    uploaded file name is never used.
 *  - At most 5 MB; only PDF, JPG and PNG, checked by the file's content
 *    (src/server/storage/fileType.ts).
 *  - Reading: callers in src/server/repositories authorize first and write
 *    the audit entry, then call `openObject`, which returns a presigned URL
 *    that expires in SIGNED_URL_TTL_SECONDS (or the bytes in development).
 */
import "server-only";

import { randomBytes } from "node:crypto";

import { z } from "zod";

import { storageProvider, type StoredObject } from "@/lib/providers/storage";
import { ValidationError } from "@/server/errors";

import { CONTENT_TYPES, checkUpload, type FileKind, MAX_UPLOAD_BYTES } from "./fileType";

export { MAX_UPLOAD_BYTES } from "./fileType";

export const SIGNED_URL_TTL_SECONDS = 5 * 60;

export type ObjectPrefix = "cred" | "photo";

const KEY = /^(cred|photo)\/[a-f0-9]{32}\.(pdf|jpg|png)$/;

export function isStorageKey(key: string): boolean {
  return KEY.test(key);
}

export function newObjectKey(prefix: ObjectPrefix, kind: FileKind): string {
  return `${prefix}/${randomBytes(16).toString("hex")}.${kind}`;
}

function uploadError(message: string): ValidationError {
  return new ValidationError(
    new z.ZodError([{ code: "custom", path: ["file"], message, input: undefined }]),
  );
}

/** Validates and stores an uploaded file. Returns the new private key. */
export async function storeUpload(
  file: unknown,
  allowed: readonly FileKind[],
  prefix: ObjectPrefix,
): Promise<{ key: string; kind: FileKind }> {
  if (!(file instanceof Blob) || file.size === 0) throw uploadError("Choose a file to upload.");
  // Refuse before reading anything into memory.
  if (file.size > MAX_UPLOAD_BYTES) throw uploadError("The file is larger than 5 MB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const check = checkUpload(
    {
      bytes,
      name: file instanceof File ? file.name : undefined,
      claimedType: file.type || undefined,
    },
    allowed,
  );
  if (!check.ok) throw uploadError(check.message);
  const key = newObjectKey(prefix, check.kind);
  await storageProvider().put(key, bytes, check.contentType);
  return { key, kind: check.kind };
}

export type OpenedObject =
  { kind: "redirect"; url: string } | { kind: "bytes"; object: StoredObject };

/**
 * A short-lived way to read an object the caller has ALREADY authorized.
 * Never call this without an authorization check and an audit entry.
 */
export async function openObject(
  key: string,
  now: Date = new Date(),
): Promise<OpenedObject | null> {
  if (!isStorageKey(key)) return null;
  const kind = key.slice(key.lastIndexOf(".") + 1) as FileKind;
  const provider = storageProvider();
  const url = await provider.signedGetUrl(
    key,
    {
      expiresInSeconds: SIGNED_URL_TTL_SECONDS,
      contentType: CONTENT_TYPES[kind],
      disposition: kind === "pdf" ? "attachment" : "inline",
      fileName: `document.${kind}`,
    },
    now,
  );
  if (url) return { kind: "redirect", url };
  const object = await provider.get(key);
  return object ? { kind: "bytes", object } : null;
}
