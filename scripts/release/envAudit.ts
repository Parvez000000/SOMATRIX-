/**
 * Environment audit (Part 12, `npm run check:env`). Pure functions; the CLI
 * is scripts/check-env.ts. Every message names a variable and a rule, never
 * a value.
 */
import {
  EnvValidationError,
  ENV_VARIABLE_NAMES,
  NON_SECRET_ENV_NAMES,
  parseServerEnv,
  SECRET_ENV_NAMES,
} from "../../src/lib/env.schema";

import type { EnvSource } from "./loadEnv";
import { fingerprint, secretLikeValue, TURNSTILE_TEST_KEY, urlPassword } from "./secretPatterns";

/** In .env.example but not read by src/lib/env.ts, on purpose. */
const EXTRA_DOCUMENTED_NAMES = [
  "MIGRATION_DATABASE_URL", // prisma.config.ts only
  "SECRET_FINGERPRINTS_OTHER_ENVS", // read by check:env only
  "TEST_REDIS_URL",
  "TEST_ADMIN_DATABASE_URL",
] as const;

/** NEXT_PUBLIC_ names that look like a key but are public by design. */
const PUBLIC_BY_DESIGN = ["NEXT_PUBLIC_TURNSTILE_SITE_KEY"] as const;

const SECRET_NAME_WORDS =
  /SECRET|PASSWORD|PASSWD|TOKEN|PRIVATE|CREDENTIAL|API_?KEY|ACCESS_?KEY|PEPPER|DATABASE|DB_URL|DSN|REDIS|SESSION|CRON|ENCRYPTION|SIGNING/;

const PLACEHOLDER_WORDS =
  /change[-_ ]?me|replace[-_ ]?me|placeholder|your[-_]|example|dummy|xxxx|todo|fixme|insert[-_ ]|^(?:secret|password|test|admin|default|none|null|undefined|empty)$|12345678|^(.)\1+$/i;

/** Random secrets that must be long and varied. */
const RANDOM_SECRETS = ["SESSION_SECRET", "PASSWORD_PEPPER", "CRON_SECRET"] as const;
const URL_SECRETS = ["DATABASE_URL", "MIGRATION_DATABASE_URL", "RATE_LIMIT_REDIS_URL"] as const;
const MIN_SECRET_BYTES = 32;
const MIN_KEY_LENGTH = 16;
const MIN_URL_PASSWORD = 16;

export type Template = { assigned: Map<string, string>; commented: Set<string> };

/** Names in .env.example: `NAME=value` lines and documented `# NAME=` lines. */
export function parseEnvExample(text: string): Template {
  const assigned = new Map<string, string>();
  const commented = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    const a = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line);
    if (a) {
      assigned.set(a[1]!, a[2]!.trim());
      continue;
    }
    const c = /^#\s*([A-Z][A-Z0-9_]*)=/.exec(line);
    if (c) commented.add(c[1]!);
  }
  return { assigned, commented };
}

/** Problems with a NEXT_PUBLIC_ variable's name or value. */
export function publicVariableProblems(name: string, value: string | undefined): string[] {
  if (!name.startsWith("NEXT_PUBLIC_")) return [];
  const problems: string[] = [];
  const isAllowed = (PUBLIC_BY_DESIGN as readonly string[]).includes(name);
  if (!isAllowed && SECRET_NAME_WORDS.test(name.slice("NEXT_PUBLIC_".length))) {
    problems.push(
      `${name} looks like a secret but NEXT_PUBLIC_ variables are sent to every browser: rename it without NEXT_PUBLIC_ and read it on the server`,
    );
  }
  if (value) {
    const why = secretLikeValue(value);
    if (why) problems.push(`${name} looks like a secret (${why}); NEXT_PUBLIC_ values are public`);
  }
  return problems;
}

/** .env.example against the schema, and its NEXT_PUBLIC_ entries. */
export function auditTemplate(exampleText: string): string[] {
  const t = parseEnvExample(exampleText);
  const documented = new Set([...t.assigned.keys(), ...t.commented]);
  const problems: string[] = [];
  for (const name of ENV_VARIABLE_NAMES) {
    if (!documented.has(name)) {
      problems.push(`${name} is read by src/lib/env.ts but missing from .env.example`);
    }
  }
  const known = new Set<string>([...ENV_VARIABLE_NAMES, ...EXTRA_DOCUMENTED_NAMES]);
  for (const name of documented) {
    if (!known.has(name)) {
      problems.push(`${name} is in .env.example but src/lib/env.ts does not read it`);
    }
  }
  const classified = new Set<string>([...SECRET_ENV_NAMES, ...NON_SECRET_ENV_NAMES]);
  for (const name of ENV_VARIABLE_NAMES) {
    if (!classified.has(name)) {
      problems.push(`${name} is not classified as secret or non-secret in src/lib/env.schema.ts`);
    }
  }
  for (const name of documented)
    problems.push(...publicVariableProblems(name, t.assigned.get(name)));
  // The template must not carry real values for secrets.
  for (const name of SECRET_ENV_NAMES) {
    const value = t.assigned.get(name);
    if (!value) continue;
    const pw = urlPassword(value);
    const isUrl = (URL_SECRETS as readonly string[]).includes(name);
    if (isUrl ? pw !== null && pw !== "PASSWORD" : true) {
      problems.push(`${name} in .env.example must be empty (or use the PASSWORD placeholder)`);
    }
  }
  return problems;
}

export type RuntimeOptions = {
  /** Secret values committed in the repository (examples, test fixtures). */
  committedValues?: (value: string) => boolean;
  /** Secret values from another stage's env file (--compare-with). */
  otherStageValues?: ReadonlySet<string>;
  /** Fingerprints of other stages' secrets (SECRET_FINGERPRINTS_OTHER_ENVS). */
  otherStageFingerprints?: ReadonlySet<string>;
};

/** The values of a secret variable that must be unique per stage. */
export function secretParts(name: string, value: string): string[] {
  if ((URL_SECRETS as readonly string[]).includes(name)) {
    // A connection URL without a password (local Redis, a private network
    // host) carries nothing secret; only the password and the URL with it are.
    const pw = urlPassword(value);
    return pw ? [value, pw] : [];
  }
  if (name === "FIELD_ENCRYPTION_OLD_KEYS") {
    return value
      .split(",")
      .map((p) => p.split(":")[1]?.trim() ?? "")
      .filter(Boolean);
  }
  return [value];
}

export function parseFingerprints(value: string | undefined): Set<string> {
  return new Set(
    (value ?? "")
      .split(/[\s,]+/)
      .map((f) => f.trim().toLowerCase())
      .filter((f) => /^[0-9a-f]{16}$/.test(f)),
  );
}

/**
 * Checks a real environment (the one a build or server will use).
 * Returns problems (fail) and notes (informational).
 */
export function auditRuntime(
  source: EnvSource,
  opts: RuntimeOptions = {},
): { problems: string[]; notes: string[] } {
  const problems: string[] = [];
  const notes: string[] = [];
  const get = (n: string) => source[n];
  const set = (n: string) => (get(n) ?? "").trim() !== "";
  const appEnv = get("APP_ENV")?.trim();
  const strict = appEnv !== "development";

  // 1. Every rule of the app's own schema (required, formats, https, TLS, flags).
  try {
    parseServerEnv(source);
  } catch (error) {
    if (error instanceof EnvValidationError) problems.push(...error.problems);
    else problems.push("the environment could not be checked");
  }

  // 2. Empty keys: defined but blank.
  for (const name of [...SECRET_ENV_NAMES, ...NON_SECRET_ENV_NAMES]) {
    const v = get(name);
    if (v !== undefined && v.trim() === "" && strict && name !== "FIELD_ENCRYPTION_OLD_KEYS") {
      const optional = [
        "RATE_LIMIT_REDIS_TOKEN",
        "CORS_ALLOWED_ORIGINS",
        "TURNSTILE_VERIFY_URL",
        "MIGRATION_DATABASE_URL",
        "GOOGLE_CLIENT_ID",
        "GOOGLE_CLIENT_SECRET",
        "GOOGLE_OAUTH_TEST_URL",
      ];
      if (!optional.includes(name)) problems.push(`${name} is set but empty`);
    }
  }

  // 3. Weak or placeholder secrets.
  for (const name of SECRET_ENV_NAMES) {
    const v = get(name)?.trim();
    if (!v) continue;
    if ((URL_SECRETS as readonly string[]).includes(name)) {
      const pw = urlPassword(v);
      if (pw !== null && PLACEHOLDER_WORDS.test(pw)) {
        problems.push(`${name} has a placeholder password`);
      } else if (pw !== null && strict && pw.length < MIN_URL_PASSWORD) {
        problems.push(
          `${name} password must be at least ${MIN_URL_PASSWORD} characters outside development`,
        );
      } else if (pw === null && strict && name === "DATABASE_URL") {
        problems.push(`${name} must include a password outside development`);
      }
      continue;
    }
    if (name === "FIELD_ENCRYPTION_OLD_KEYS" || name === "FIELD_ENCRYPTION_KEY") {
      for (const key of secretParts(name, v)) {
        const bytes = Buffer.from(key, "base64");
        if (bytes.length > 0 && new Set(bytes).size < 12) {
          problems.push(`${name} is not random (too few distinct bytes)`);
          break;
        }
      }
      continue;
    }
    if (PLACEHOLDER_WORDS.test(v)) {
      problems.push(`${name} looks like a placeholder value`);
      continue;
    }
    if ((RANDOM_SECRETS as readonly string[]).includes(name)) {
      if (Buffer.byteLength(v, "utf8") < MIN_SECRET_BYTES) {
        problems.push(`${name} is too short (at least ${MIN_SECRET_BYTES} bytes of random data)`);
      } else if (new Set(v).size < 12) {
        problems.push(`${name} is not random (too few distinct characters)`);
      }
    } else if (strict && v.length < MIN_KEY_LENGTH) {
      problems.push(`${name} is too short to be a real key`);
    }
  }
  if (strict) {
    for (const name of ["TURNSTILE_SECRET_KEY", "NEXT_PUBLIC_TURNSTILE_SITE_KEY"]) {
      if (TURNSTILE_TEST_KEY.test(get(name)?.trim() ?? "")) {
        problems.push(`${name} is a Cloudflare test key; use the real key outside development`);
      }
    }
  }

  // 4. NEXT_PUBLIC_ names and values in the real environment.
  const secretValues = new Set(
    SECRET_ENV_NAMES.flatMap((n) => (set(n) ? secretParts(n, get(n)!.trim()) : [])).filter(
      (v) => v.length >= 8,
    ),
  );
  for (const [name, value] of Object.entries(source)) {
    if (!name.startsWith("NEXT_PUBLIC_")) continue;
    problems.push(...publicVariableProblems(name, value?.trim()));
    if (value && secretValues.has(value.trim())) {
      problems.push(`${name} has the same value as a secret variable`);
    }
  }

  // 5. One secret value used for two different variables.
  const seen = new Map<string, string>();
  for (const name of SECRET_ENV_NAMES) {
    if (!set(name) || (URL_SECRETS as readonly string[]).includes(name)) continue;
    for (const part of secretParts(name, get(name)!.trim())) {
      const other = seen.get(part);
      if (other && other !== name) problems.push(`${name} reuses the value of ${other}`);
      seen.set(part, name);
    }
  }

  // 6. Placeholder content is never allowed in production.
  if (appEnv === "production" && get("ALLOW_PLACEHOLDER_CONTENT")?.trim() === "true") {
    const msg = "ALLOW_PLACEHOLDER_CONTENT may be true only when APP_ENV is development or staging";
    if (!problems.includes(msg)) problems.push(msg);
  }

  // 7. Staging and production must not share secrets with other stages.
  if (appEnv === "production" || appEnv === "staging") {
    const fps = opts.otherStageFingerprints ?? new Set<string>();
    if (appEnv === "production" && fps.size === 0 && !opts.otherStageValues?.size) {
      notes.push(
        "SECRET_FINGERPRINTS_OTHER_ENVS is not set, so only committed development values were compared (docs/DEPLOYMENT.md)",
      );
    }
    for (const name of SECRET_ENV_NAMES) {
      if (!set(name)) continue;
      const parts = secretParts(name, get(name)!.trim()).filter((p) => p.length >= 8);
      if (parts.some((p) => opts.committedValues?.(p))) {
        problems.push(`${name} uses a development value that is committed in the repository`);
      } else if (parts.some((p) => opts.otherStageValues?.has(p))) {
        problems.push(`${name} has the same value as in the other environment file`);
      } else if (parts.some((p) => fps.has(fingerprint(p)))) {
        problems.push(`${name} has the same value as in another environment (fingerprint match)`);
      }
    }
  }

  return { problems: [...new Set(problems)], notes };
}

/** Fingerprints of this environment's secrets, for SECRET_FINGERPRINTS_OTHER_ENVS elsewhere. */
export function secretFingerprints(source: EnvSource): { name: string; fingerprints: string[] }[] {
  return SECRET_ENV_NAMES.filter((n) => (source[n] ?? "").trim() !== "").map((name) => ({
    name,
    fingerprints: secretParts(name, source[name]!.trim())
      .filter((p) => p.length >= 8)
      .map(fingerprint),
  }));
}

/** Values from a secret variable in another env file, for --compare-with. */
export function otherStageSecretValues(other: Record<string, string>): Set<string> {
  const out = new Set<string>();
  for (const name of SECRET_ENV_NAMES) {
    const v = other[name]?.trim();
    if (!v) continue;
    for (const part of secretParts(name, v)) if (part.length >= 8) out.add(part);
  }
  return out;
}
