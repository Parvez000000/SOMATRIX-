/**
 * Environment schema and parser.
 *
 * This module is pure (no "server-only" import) so it can be unit tested.
 * Application code must NOT import it directly: use `@/lib/env` on the
 * server and `@/lib/public-env` for browser-safe values.
 *
 * Error messages never contain the value of any variable, only its name and
 * what is wrong with it, so they are safe to print in logs.
 */
import { z } from "zod";

import { indianMobile } from "./validation/common";

const APP_ENVS = ["development", "staging", "production"] as const;
const MIN_SECRET_BYTES = 32;
const ENCRYPTION_KEY_BYTES = 32;

type RawEnv = Record<string, string | undefined>;

/** Treat empty strings as "not set" so `FOO=` in a .env file counts as missing. */
function clean(source: RawEnv): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(source)) {
    if (typeof value === "string" && value.trim() !== "") out[key] = value.trim();
  }
  return out;
}

const required = (name: string) =>
  z.string({ error: `${name} is required` }).min(1, { error: `${name} is required` });

const secret = (name: string, minBytes = MIN_SECRET_BYTES) =>
  required(name).refine((v) => Buffer.byteLength(v, "utf8") >= minBytes, {
    error: `${name} must be at least ${minBytes} bytes long`,
  });

const httpUrl = (name: string) =>
  required(name).refine(
    (v) => {
      try {
        const u = new URL(v);
        return u.protocol === "http:" || u.protocol === "https:";
      } catch {
        return false;
      }
    },
    { error: `${name} must be a valid http(s) URL` },
  );

const urlWithProtocols = (name: string, protocols: readonly string[]) =>
  required(name).refine(
    (v) => {
      try {
        return protocols.includes(new URL(v).protocol);
      } catch {
        return false;
      }
    },
    { error: `${name} must be a valid URL using ${protocols.join(" or ")}` },
  );

const booleanFlag = (name: string) =>
  z
    .enum(["true", "false"], { error: `${name} must be "true" or "false"` })
    .default("false")
    .transform((v) => v === "true");

const base64Key = (name: string, bytes: number) =>
  required(name).refine(
    (v) => {
      if (!/^[A-Za-z0-9+/]+={0,2}$/.test(v)) return false;
      return Buffer.from(v, "base64").length === bytes;
    },
    { error: `${name} must be base64 that decodes to exactly ${bytes} bytes` },
  );

const email = (name: string) =>
  required(name).refine((v) => z.email().safeParse(v).success, {
    error: `${name} must be a valid email address`,
  });

/** Display name plus address, e.g. `SOMATRIX <noreply@example.com>`, or a bare address. */
const emailFrom = (name: string) =>
  required(name).refine(
    (v) => {
      const match = /^(?:[^<>]+<([^<>\s]+)>|([^<>\s]+))$/.exec(v);
      const address = match?.[1] ?? match?.[2];
      return address !== undefined && z.email().safeParse(address).success;
    },
    { error: `${name} must be an email address or "Name <address>"` },
  );

const KEY_ID_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;

/**
 * Request headers that a hosting proxy may set with the real client IP. Only
 * the one named in TRUSTED_IP_HEADER is read (Part 11); anything else a
 * client sends is ignored. "none" means no proxy (local development).
 */
const TRUSTED_IP_HEADERS = [
  "none",
  "x-forwarded-for",
  "x-real-ip",
  "cf-connecting-ip",
  "true-client-ip",
  "fly-client-ip",
] as const;

/** `https://a.example,https://b.example`: exact origins only, no wildcards or paths. */
export function parseOriginList(value: string): string[] | null {
  const out: string[] = [];
  for (const raw of value.split(",")) {
    const v = raw.trim();
    if (!v || v.includes("*")) return null;
    let u: URL;
    try {
      u = new URL(v);
    } catch {
      return null;
    }
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    if (u.origin !== v) return null;
    out.push(u.origin);
  }
  return out;
}

/**
 * Parse `id:base64key,id:base64key`. Returns null when malformed. Exported for
 * the crypto module so both agree on the format.
 */
export function parseOldKeys(value: string): { id: string; key: Buffer }[] | null {
  const out: { id: string; key: Buffer }[] = [];
  for (const part of value.split(",")) {
    const [id, b64, extra] = part.trim().split(":");
    if (!id || !b64 || extra !== undefined || !KEY_ID_PATTERN.test(id)) return null;
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) return null;
    const key = Buffer.from(b64, "base64");
    if (key.length !== ENCRYPTION_KEY_BYTES) return null;
    if (out.some((k) => k.id === id)) return null;
    out.push({ id, key });
  }
  return out;
}

/**
 * Part 14: a local development address: localhost (or *.localhost, *.local),
 * a loopback address, or a private network address (so the dev server can be
 * opened from a phone on the same Wi-Fi).
 */
export function isLocalAppUrl(appUrl: string): boolean {
  let host: string;
  try {
    host = new URL(appUrl).hostname.toLowerCase();
  } catch {
    return false;
  }
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) return true;
  if (host === "[::1]") return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

const SSL_MODES_REQUIRED = ["require", "verify-ca", "verify-full"];

/**
 * Variables that are always required, in every APP_ENV.
 */
const alwaysRequired = z.object({
  APP_ENV: z.enum(APP_ENVS, {
    error: `APP_ENV must be one of: ${APP_ENVS.join(", ")}`,
  }),
  NODE_ENV: z.enum(["development", "test", "production"], {
    error: "NODE_ENV must be one of: development, test, production",
  }),
  APP_URL: httpUrl("APP_URL"),
  DATABASE_URL: urlWithProtocols("DATABASE_URL", ["postgres:", "postgresql:"]),
  SESSION_SECRET: secret("SESSION_SECRET"),
  FIELD_ENCRYPTION_KEY: base64Key("FIELD_ENCRYPTION_KEY", ENCRYPTION_KEY_BYTES),
  FIELD_ENCRYPTION_KEY_ID: required("FIELD_ENCRYPTION_KEY_ID").regex(KEY_ID_PATTERN, {
    error: "FIELD_ENCRYPTION_KEY_ID must be 1 to 32 letters, digits, hyphens or underscores",
  }),
  /**
   * Retired encryption keys, still needed to decrypt old data during key
   * rotation: comma-separated `id:base64key` pairs. Optional.
   */
  FIELD_ENCRYPTION_OLD_KEYS: z
    .string()
    .optional()
    .refine((v) => v === undefined || parseOldKeys(v) !== null, {
      error:
        "FIELD_ENCRYPTION_OLD_KEYS must be comma-separated id:base64key pairs (32-byte keys, unique ids)",
    }),
  PASSWORD_PEPPER: secret("PASSWORD_PEPPER"),
  VISIT_NOTES_ENABLED: booleanFlag("VISIT_NOTES_ENABLED"),
  COVERAGE_MODE: z.enum(["block"], { error: 'COVERAGE_MODE must be "block"' }).default("block"),
  /** Region name used to sign storage requests ("auto" suits Cloudflare R2). */
  STORAGE_REGION: z
    .string()
    .regex(/^[a-z0-9-]{2,32}$/, { error: "STORAGE_REGION must be a region name like ap-south-1" })
    .default("auto"),
  ALLOW_PLACEHOLDER_CONTENT: booleanFlag("ALLOW_PLACEHOLDER_CONTENT"),
  /** Part 11: the one header the hosting proxy sets with the client IP. */
  TRUSTED_IP_HEADER: z
    .enum(TRUSTED_IP_HEADERS, {
      error: `TRUSTED_IP_HEADER must be one of: ${TRUSTED_IP_HEADERS.join(", ")}`,
    })
    .default("none"),
  /**
   * For x-forwarded-for: how many trusted proxies append to the header. The
   * client IP is the entry this many places from the right (default 1: the
   * entry added by the proxy closest to the app).
   */
  TRUSTED_PROXY_HOPS: z
    .string()
    .regex(/^[1-5]$/, { error: "TRUSTED_PROXY_HOPS must be a whole number from 1 to 5" })
    .default("1")
    .transform(Number),
  /** Upstash REST token, needed only when RATE_LIMIT_REDIS_URL is an https:// REST URL. */
  RATE_LIMIT_REDIS_TOKEN: z.string().optional(),
  /**
   * Exact origins allowed to make cross-origin requests to a route that opts
   * in to CORS. No route does today (the app is same-origin only). Optional.
   */
  CORS_ALLOWED_ORIGINS: z
    .string()
    .optional()
    .refine((v) => v === undefined || parseOriginList(v) !== null, {
      error:
        "CORS_ALLOWED_ORIGINS must be comma-separated exact origins like https://example.com (no wildcards or paths)",
    }),
  /**
   * Development and tests only: send Turnstile token checks to this URL
   * instead of Cloudflare (the end-to-end tests run a local stand-in).
   */
  TURNSTILE_VERIFY_URL: z
    .string()
    .optional()
    .refine((v) => v === undefined || /^http:\/\/(localhost|127\.0\.0\.1):\d{2,5}\//.test(v), {
      error: "TURNSTILE_VERIFY_URL must be a http://localhost:<port>/ URL",
    }),
  NEXT_PUBLIC_SITE_NAME: z.string().min(1).default("SOMATRIX"),
  /**
   * The SOMATRIX WhatsApp number for the floating "Any queries? WhatsApp us!"
   * button. Optional in every APP_ENV: without it the button is hidden.
   */
  NEXT_PUBLIC_WHATSAPP_NUMBER: z
    .string()
    .optional()
    .refine((v) => v === undefined || indianMobile.safeParse(v).success, {
      error: "NEXT_PUBLIC_WHATSAPP_NUMBER must be a 10-digit Indian mobile number (optional +91)",
    }),
  /**
   * Sign in with Google for customers (docs/AUTH.md). Optional in every
   * APP_ENV: set both or neither. Without them the Google button is hidden.
   */
  GOOGLE_CLIENT_ID: z
    .string()
    .optional()
    .refine(
      (v) => v === undefined || /^[A-Za-z0-9.-]{10,200}\.apps\.googleusercontent\.com$/.test(v),
      {
        error: "GOOGLE_CLIENT_ID must look like 1234-abc.apps.googleusercontent.com",
      },
    ),
  GOOGLE_CLIENT_SECRET: z
    .string()
    .optional()
    .refine((v) => v === undefined || /^[\x21-\x7e]{16,200}$/.test(v), {
      error: "GOOGLE_CLIENT_SECRET must be the client secret from Google Cloud Console",
    }),
  /**
   * Development and tests only: send Google sign-in to this local stand-in
   * (its /authorize and /token paths) instead of Google.
   */
  GOOGLE_OAUTH_TEST_URL: z
    .string()
    .optional()
    .refine((v) => v === undefined || /^http:\/\/(localhost|127\.0\.0\.1):\d{2,5}$/.test(v), {
      error: "GOOGLE_OAUTH_TEST_URL must be a http://localhost:<port> URL",
    }),
});

/**
 * Provider keys and public contact details. Optional while APP_ENV is
 * development; required in staging and production.
 */
const providerShape = {
  EMAIL_API_KEY: required("EMAIL_API_KEY"),
  EMAIL_FROM: emailFrom("EMAIL_FROM"),
  STORAGE_ENDPOINT: httpUrl("STORAGE_ENDPOINT"),
  STORAGE_BUCKET: required("STORAGE_BUCKET"),
  STORAGE_ACCESS_KEY: required("STORAGE_ACCESS_KEY"),
  STORAGE_SECRET_KEY: required("STORAGE_SECRET_KEY"),
  TURNSTILE_SECRET_KEY: required("TURNSTILE_SECRET_KEY"),
  CRON_SECRET: secret("CRON_SECRET"),
  RATE_LIMIT_REDIS_URL: urlWithProtocols("RATE_LIMIT_REDIS_URL", ["redis:", "rediss:", "https:"]),
  NEXT_PUBLIC_SUPPORT_PHONE: required("NEXT_PUBLIC_SUPPORT_PHONE").regex(/^\+?[0-9 -]{8,16}$/, {
    error: "NEXT_PUBLIC_SUPPORT_PHONE must be a phone number (digits, spaces, hyphens, optional +)",
  }),
  NEXT_PUBLIC_SUPPORT_EMAIL: email("NEXT_PUBLIC_SUPPORT_EMAIL"),
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: required("NEXT_PUBLIC_TURNSTILE_SITE_KEY"),
};

const providersRequired = z.object(providerShape);
const providersOptional = providersRequired.partial();

/** Every variable the app reads through src/lib/env.ts (Part 12: npm run check:env). */
export const ENV_VARIABLE_NAMES: readonly string[] = Object.freeze([
  ...Object.keys(alwaysRequired.shape),
  ...Object.keys(providerShape),
]);

/**
 * Variables whose values are secrets. They must never reach the browser
 * bundle, logs or the repository, and each deployment stage needs its own
 * values. DATABASE_URL and RATE_LIMIT_REDIS_URL count because they carry a
 * password. MIGRATION_DATABASE_URL is read only by prisma.config.ts.
 */
export const SECRET_ENV_NAMES = Object.freeze([
  "DATABASE_URL",
  "MIGRATION_DATABASE_URL",
  "SESSION_SECRET",
  "FIELD_ENCRYPTION_KEY",
  "FIELD_ENCRYPTION_OLD_KEYS",
  "PASSWORD_PEPPER",
  "EMAIL_API_KEY",
  "STORAGE_ACCESS_KEY",
  "STORAGE_SECRET_KEY",
  "TURNSTILE_SECRET_KEY",
  "CRON_SECRET",
  "RATE_LIMIT_REDIS_URL",
  "RATE_LIMIT_REDIS_TOKEN",
  "GOOGLE_CLIENT_SECRET",
] as const);

/** Variables that are not secret (configuration, flags and public values). */
export const NON_SECRET_ENV_NAMES = Object.freeze([
  "APP_ENV",
  "NODE_ENV",
  "APP_URL",
  "FIELD_ENCRYPTION_KEY_ID",
  "VISIT_NOTES_ENABLED",
  "COVERAGE_MODE",
  "STORAGE_REGION",
  "ALLOW_PLACEHOLDER_CONTENT",
  "TRUSTED_IP_HEADER",
  "TRUSTED_PROXY_HOPS",
  "CORS_ALLOWED_ORIGINS",
  "TURNSTILE_VERIFY_URL",
  "NEXT_PUBLIC_SITE_NAME",
  "NEXT_PUBLIC_WHATSAPP_NUMBER",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_OAUTH_TEST_URL",
  "EMAIL_FROM",
  "STORAGE_ENDPOINT",
  "STORAGE_BUCKET",
  "NEXT_PUBLIC_SUPPORT_PHONE",
  "NEXT_PUBLIC_SUPPORT_EMAIL",
  "NEXT_PUBLIC_TURNSTILE_SITE_KEY",
] as const);

export type ServerEnv = z.output<typeof alwaysRequired> &
  z.output<typeof providersOptional> & {
    /** True when APP_ENV is production. */
    isProduction: boolean;
  };

export class EnvValidationError extends Error {
  readonly problems: string[];
  constructor(problems: string[]) {
    super(
      "Invalid environment configuration. Fix these variables (see .env.example):\n" +
        problems.map((p) => `  - ${p}`).join("\n"),
    );
    this.name = "EnvValidationError";
    this.problems = problems;
  }
}

function describe(issues: z.core.$ZodIssue[]): string[] {
  // Only our own messages are used. They name the variable and the rule,
  // never its value. Fall back to a generic message for anything else.
  return issues.map((issue) => {
    const key = issue.path.join(".") || "environment";
    const msg = issue.message;
    return msg.startsWith(key) ? msg : `${key} is invalid`;
  });
}

/**
 * Parse and validate an environment object. Throws `EnvValidationError`
 * listing every problem at once.
 */
export function parseServerEnv(source: RawEnv): ServerEnv {
  const input = clean(source);
  const problems: string[] = [];

  const base = alwaysRequired.safeParse(input);
  if (!base.success) problems.push(...describe(base.error.issues));

  const appEnv = APP_ENVS.find((e) => e === input.APP_ENV);
  // Development may leave provider keys unset; anything else (including an
  // invalid APP_ENV) is treated as strict.
  const providerSchema = appEnv === "development" ? providersOptional : providersRequired;
  const providers = providerSchema.safeParse(input);
  if (!providers.success) problems.push(...describe(providers.error.issues));

  if (base.success) {
    const b = base.data;
    if (b.ALLOW_PLACEHOLDER_CONTENT && b.APP_ENV === "production") {
      problems.push(
        "ALLOW_PLACEHOLDER_CONTENT may be true only when APP_ENV is development or staging",
      );
    }
    if (Boolean(b.GOOGLE_CLIENT_ID) !== Boolean(b.GOOGLE_CLIENT_SECRET)) {
      problems.push(
        "GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set together (or both left empty)",
      );
    }
    if (b.FIELD_ENCRYPTION_OLD_KEYS) {
      const ids = parseOldKeys(b.FIELD_ENCRYPTION_OLD_KEYS)?.map((k) => k.id) ?? [];
      if (ids.includes(b.FIELD_ENCRYPTION_KEY_ID)) {
        problems.push("FIELD_ENCRYPTION_OLD_KEYS must not reuse FIELD_ENCRYPTION_KEY_ID");
      }
    }
    // Part 14 (finding F-05): development turns off several protections
    // (provider keys, Turnstile, the trusted IP header, database TLS). It is
    // refused for a public address, so one wrong variable on a real host
    // cannot quietly turn them all off.
    if (b.APP_ENV === "development" && !isLocalAppUrl(b.APP_URL)) {
      problems.push(
        "APP_ENV=development is allowed only with a local APP_URL (localhost or a private network address)",
      );
    }
    if (b.APP_ENV !== "development") {
      if (b.TRUSTED_IP_HEADER === "none") {
        problems.push(
          "TRUSTED_IP_HEADER must name the client IP header set by your host outside development",
        );
      }
      // Part 11: HSTS and upgrade-insecure-requests only work over https.
      if (b.APP_ENV === "staging" && !b.APP_URL.startsWith("https://")) {
        problems.push("APP_URL must use https when APP_ENV is staging");
      }
      if (b.TURNSTILE_VERIFY_URL) {
        problems.push("TURNSTILE_VERIFY_URL may be set only when APP_ENV is development");
      }
      if (b.GOOGLE_OAUTH_TEST_URL) {
        problems.push("GOOGLE_OAUTH_TEST_URL may be set only when APP_ENV is development");
      }
      // Database hardening (docs/DATABASE.md): TLS required and never a superuser login.
      const db = new URL(b.DATABASE_URL);
      if (!SSL_MODES_REQUIRED.includes(db.searchParams.get("sslmode") ?? "")) {
        problems.push(
          "DATABASE_URL must set sslmode=verify-full (or require / verify-ca) outside development",
        );
      }
      if (decodeURIComponent(db.username) === "postgres") {
        problems.push(
          "DATABASE_URL must use the least-privilege app role, not postgres, outside development",
        );
      }
    }
    if (b.APP_ENV === "production") {
      if (b.NODE_ENV !== "production") {
        problems.push("NODE_ENV must be production when APP_ENV is production");
      }
      if (!b.APP_URL.startsWith("https://")) {
        problems.push("APP_URL must use https when APP_ENV is production");
      }
    }
  }

  if (providers.success) {
    const url = providers.data.RATE_LIMIT_REDIS_URL;
    if (url?.startsWith("https:") && !input.RATE_LIMIT_REDIS_TOKEN) {
      problems.push(
        "RATE_LIMIT_REDIS_TOKEN is required when RATE_LIMIT_REDIS_URL is an https:// URL",
      );
    }
  }

  if (problems.length > 0 || !base.success || !providers.success) {
    throw new EnvValidationError(problems);
  }

  return Object.freeze({
    ...base.data,
    ...providers.data,
    isProduction: base.data.APP_ENV === "production",
  });
}
