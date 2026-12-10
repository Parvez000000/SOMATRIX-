/**
 * Private object storage adapter (CLAUDE.md: external services go through
 * src/lib/providers). Holds practitioner credential documents and photos.
 *
 *  - S3-compatible storage (path-style requests, AWS Signature Version 4)
 *    when STORAGE_* is set (required in staging and production). The bucket
 *    must be private: objects are read only through short-lived presigned
 *    URLs that the server issues after an authorization check
 *    (src/server/storage).
 *  - In tests: kept in memory.
 *  - In development without keys: files go to the gitignored `.dev-storage/`
 *    folder, outside /public, and the app streams them itself after the same
 *    authorization check.
 *
 * Signing is implemented here with node:crypto (about 100 lines) rather than
 * pulling in the AWS SDK. Errors never include keys, URLs or file contents.
 */
import "server-only";

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { env } from "@/lib/env";

import { presignUrl, type SigV4Credentials, signedHeaders, uriEncode } from "./sigv4";

export interface StoredObject {
  bytes: Uint8Array;
  contentType: string;
}

export interface SignedGetOptions {
  expiresInSeconds: number;
  contentType: string;
  /** "inline" for images, "attachment" for PDFs. */
  disposition: "inline" | "attachment";
  /** Suggested download name (ASCII, no path). */
  fileName: string;
}

export interface StorageProvider {
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  /** A presigned URL, or null when the app must stream the object itself (development, tests). */
  signedGetUrl(key: string, opts: SignedGetOptions, now?: Date): Promise<string | null>;
  /** Only for providers whose signedGetUrl returns null. */
  get(key: string): Promise<StoredObject | null>;
}

export class StorageError extends Error {
  constructor(what: string) {
    super(`Storage request failed (${what})`);
    this.name = "StorageError";
  }
}

export class StorageNotConfiguredError extends Error {
  constructor() {
    super("Document storage is not configured.");
    this.name = "StorageNotConfiguredError";
  }
}

function s3Provider(cfg: {
  endpoint: string;
  bucket: string;
  creds: SigV4Credentials;
}): StorageProvider {
  const base = new URL(cfg.endpoint);
  const pathFor = (key: string) => `/${uriEncode(cfg.bucket)}/${uriEncode(key, true)}`;
  return {
    async put(key, bytes, contentType) {
      const path = pathFor(key);
      const headers = signedHeaders({
        method: "PUT",
        host: base.host,
        path,
        creds: cfg.creds,
        body: bytes,
        contentType,
        now: new Date(),
      });
      const res = await fetch(`${base.protocol}//${base.host}${path}`, {
        method: "PUT",
        headers,
        body: Buffer.from(bytes),
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) throw new StorageError(`put ${res.status}`);
    },
    async signedGetUrl(key, opts, now = new Date()) {
      return presignUrl({
        method: "GET",
        protocol: base.protocol,
        host: base.host,
        path: pathFor(key),
        creds: cfg.creds,
        expiresInSeconds: opts.expiresInSeconds,
        now,
        extraQuery: {
          "response-content-type": opts.contentType,
          "response-content-disposition": `${opts.disposition}; filename="${opts.fileName}"`,
          "response-cache-control": "private, no-store",
        },
      });
    },
    async get() {
      return null;
    },
  };
}

// ------------------------------------------------------------------ test and development

/** Objects stored while NODE_ENV is test. */
export const testObjects = new Map<string, StoredObject>();

const memoryProvider: StorageProvider = {
  async put(key, bytes, contentType) {
    testObjects.set(key, { bytes: new Uint8Array(bytes), contentType });
  },
  async signedGetUrl() {
    return null;
  },
  async get(key) {
    return testObjects.get(key) ?? null;
  },
};

const SAFE_KEY = /^[a-z]+\/[a-f0-9]{32}\.(pdf|jpg|png)$/;

const devFolderProvider: StorageProvider = {
  async put(key, bytes, contentType) {
    if (!SAFE_KEY.test(key)) throw new StorageError("key");
    const dir = join(process.cwd(), ".dev-storage");
    await mkdir(join(dir, key.split("/")[0]!), { recursive: true });
    await writeFile(join(dir, key), bytes, { mode: 0o600 });
    await writeFile(join(dir, `${key}.type`), contentType, { mode: 0o600 });
  },
  async signedGetUrl() {
    return null;
  },
  async get(key) {
    if (!SAFE_KEY.test(key)) return null;
    const dir = join(process.cwd(), ".dev-storage");
    try {
      const [bytes, contentType] = await Promise.all([
        readFile(join(dir, key)),
        readFile(join(dir, `${key}.type`), "utf8"),
      ]);
      return { bytes: new Uint8Array(bytes), contentType };
    } catch {
      return null;
    }
  },
};

let provider: StorageProvider | null = null;

export function storageProvider(): StorageProvider {
  if (provider) return provider;
  if (env.NODE_ENV === "test") provider = memoryProvider;
  else if (
    env.STORAGE_ENDPOINT &&
    env.STORAGE_BUCKET &&
    env.STORAGE_ACCESS_KEY &&
    env.STORAGE_SECRET_KEY
  ) {
    provider = s3Provider({
      endpoint: env.STORAGE_ENDPOINT,
      bucket: env.STORAGE_BUCKET,
      creds: {
        accessKey: env.STORAGE_ACCESS_KEY,
        secretKey: env.STORAGE_SECRET_KEY,
        region: env.STORAGE_REGION,
      },
    });
  } else if (env.APP_ENV === "development") provider = devFolderProvider;
  else throw new StorageNotConfiguredError();
  return provider;
}
