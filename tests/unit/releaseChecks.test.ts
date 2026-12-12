/**
 * Part 12 release checks: env audit, secret patterns, launch-content gate,
 * and the "debug off" source rules.
 */
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  auditRuntime,
  auditTemplate,
  parseEnvExample,
  parseFingerprints,
  publicVariableProblems,
  secretFingerprints,
} from "../../scripts/release/envAudit";
import { walk } from "../../scripts/release/files";
import {
  bypassAllowed,
  photoSlotFindings,
  scanText,
  stripComments,
} from "../../scripts/release/launchContent";
import {
  findSecretPatterns,
  fingerprint,
  secretLikeValue,
} from "../../scripts/release/secretPatterns";

/** Assembled at runtime so the repository secret scanners do not flag this test fixture. */
const FAKE_DB_URL = ["postgresql:", "//app:", "Sup3rS3cretPw", "@db.prod.in/x"].join("");

const rand = (n = 48) => randomBytes(n).toString("base64");

function stagingEnv(overrides: Record<string, string | undefined> = {}) {
  return {
    APP_ENV: "staging",
    NODE_ENV: "production",
    APP_URL: "https://staging.somatrix.invalid",
    DATABASE_URL: `postgresql://somatrix_app:${randomBytes(16).toString("hex")}@db.somatrix.invalid:5432/s?sslmode=verify-full`,
    SESSION_SECRET: rand(),
    FIELD_ENCRYPTION_KEY: rand(32),
    FIELD_ENCRYPTION_KEY_ID: "k1",
    PASSWORD_PEPPER: rand(),
    EMAIL_API_KEY: randomBytes(20).toString("hex"),
    EMAIL_FROM: "SOMATRIX <no-reply@somatrix.invalid>",
    STORAGE_ENDPOINT: "https://storage.somatrix.invalid",
    STORAGE_BUCKET: "bucket",
    STORAGE_ACCESS_KEY: randomBytes(12).toString("hex"),
    STORAGE_SECRET_KEY: rand(),
    TURNSTILE_SECRET_KEY: rand(),
    CRON_SECRET: rand(),
    RATE_LIMIT_REDIS_URL: `rediss://default:${randomBytes(16).toString("hex")}@redis.somatrix.invalid:6379`,
    NEXT_PUBLIC_SUPPORT_PHONE: "+91 11 0000 0000",
    NEXT_PUBLIC_SUPPORT_EMAIL: "support@somatrix.invalid",
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: "0x4AAAAAAAabcdefghijklmn",
    TRUSTED_IP_HEADER: "cf-connecting-ip",
    ...overrides,
  };
}

describe("check:env template audit", () => {
  it("the committed .env.example matches src/lib/env.ts", () => {
    expect(auditTemplate(readFileSync(".env.example", "utf8"))).toEqual([]);
  });

  it("finds missing and stale variables and real secret values", () => {
    const problems = auditTemplate(
      "APP_URL=http://localhost:3000\nOLD_THING=1\nSESSION_SECRET=abc\n",
    );
    expect(problems).toContain(
      "DATABASE_URL is read by src/lib/env.ts but missing from .env.example",
    );
    expect(problems).toContain("OLD_THING is in .env.example but src/lib/env.ts does not read it");
    expect(problems.some((p) => p.startsWith("SESSION_SECRET in .env.example must be empty"))).toBe(
      true,
    );
  });

  it("reads commented variables as documented", () => {
    const t = parseEnvExample("# NODE_ENV=development\nAPP_ENV=development\n");
    expect(t.commented.has("NODE_ENV")).toBe(true);
    expect(t.assigned.get("APP_ENV")).toBe("development");
  });
});

describe("NEXT_PUBLIC_ variables", () => {
  it.each([
    "NEXT_PUBLIC_API_KEY",
    "NEXT_PUBLIC_DATABASE_URL",
    "NEXT_PUBLIC_SESSION_SECRET",
    "NEXT_PUBLIC_STRIPE_SECRET",
  ])("%s is refused by name", (name) =>
    expect(publicVariableProblems(name, undefined).length).toBe(1),
  );

  it("allows the Turnstile site key and plain public values", () => {
    expect(
      publicVariableProblems("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "0x4AAAAAAAabcdefghijklmn"),
    ).toEqual([]);
    expect(publicVariableProblems("NEXT_PUBLIC_SUPPORT_EMAIL", "support@somatrix.invalid")).toEqual(
      [],
    );
  });

  it("refuses secret-looking values", () => {
    expect(secretLikeValue(FAKE_DB_URL)).not.toBeNull();
    expect(secretLikeValue(rand())).not.toBeNull();
    expect(secretLikeValue("SOMATRIX")).toBeNull();
    expect(publicVariableProblems("NEXT_PUBLIC_SITE_NAME", rand()).length).toBe(1);
  });
});

describe("check:env runtime audit", () => {
  it("passes a well-formed staging environment", () => {
    expect(auditRuntime(stagingEnv()).problems).toEqual([]);
  });

  it("fails on placeholder, short and empty values", () => {
    const { problems } = auditRuntime(
      stagingEnv({
        SESSION_SECRET: "changeme-changeme-changeme-changeme!!",
        CRON_SECRET: "a".repeat(40),
        PASSWORD_PEPPER: "short",
        STORAGE_SECRET_KEY: "",
        DATABASE_URL: "postgresql://somatrix_app:PASSWORD@db.somatrix.invalid/s?sslmode=require",
      }),
    );
    expect(problems).toContain("SESSION_SECRET looks like a placeholder value");
    expect(problems).toContain("CRON_SECRET looks like a placeholder value");
    expect(problems).toContain("PASSWORD_PEPPER is too short (at least 32 bytes of random data)");
    expect(problems).toContain("STORAGE_SECRET_KEY is set but empty");
    expect(problems).toContain("DATABASE_URL has a placeholder password");
  });

  it("refuses Cloudflare test keys outside development", () => {
    const { problems } = auditRuntime(
      stagingEnv({
        TURNSTILE_SECRET_KEY: "1x0000000000000000000000000000000AA",
        NEXT_PUBLIC_TURNSTILE_SITE_KEY: "1x00000000000000000000AA",
      }),
    );
    expect(problems).toContain(
      "TURNSTILE_SECRET_KEY is a Cloudflare test key; use the real key outside development",
    );
    expect(problems).toContain(
      "NEXT_PUBLIC_TURNSTILE_SITE_KEY is a Cloudflare test key; use the real key outside development",
    );
  });

  it("refuses ALLOW_PLACEHOLDER_CONTENT in production", () => {
    const { problems } = auditRuntime(
      stagingEnv({
        APP_ENV: "production",
        APP_URL: "https://somatrix.invalid",
        ALLOW_PLACEHOLDER_CONTENT: "true",
      }),
    );
    expect(problems).toContain(
      "ALLOW_PLACEHOLDER_CONTENT may be true only when APP_ENV is development or staging",
    );
  });

  it("refuses one secret used for two variables", () => {
    const shared = rand();
    const { problems } = auditRuntime(stagingEnv({ SESSION_SECRET: shared, CRON_SECRET: shared }));
    expect(problems).toContain("CRON_SECRET reuses the value of SESSION_SECRET");
  });

  it("refuses production secrets shared with development (committed, file or fingerprint)", () => {
    const prod = stagingEnv({ APP_ENV: "production", APP_URL: "https://somatrix.invalid" });
    const committed = auditRuntime(prod, { committedValues: (v) => v === prod.SESSION_SECRET });
    expect(committed.problems).toContain(
      "SESSION_SECRET uses a development value that is committed in the repository",
    );
    const file = auditRuntime(prod, { otherStageValues: new Set([prod.CRON_SECRET]) });
    expect(file.problems).toContain(
      "CRON_SECRET has the same value as in the other environment file",
    );
    const dbPassword = new URL(prod.DATABASE_URL).password;
    const fp = auditRuntime(prod, { otherStageFingerprints: new Set([fingerprint(dbPassword)]) });
    expect(fp.problems).toContain(
      "DATABASE_URL has the same value as in another environment (fingerprint match)",
    );
    expect(auditRuntime(prod).notes.join(" ")).toContain("SECRET_FINGERPRINTS_OTHER_ENVS");
  });

  it("does not treat a connection URL without a password as a secret", () => {
    const committed = (v: string) => v === "redis://127.0.0.1:6379";
    const prod = stagingEnv({ RATE_LIMIT_REDIS_URL: "redis://127.0.0.1:6379" });
    expect(auditRuntime(prod, { committedValues: committed }).problems).toEqual([]);
  });

  it("prints fingerprints that never contain the value", () => {
    const env = stagingEnv();
    const fps = secretFingerprints(env).flatMap((s) => s.fingerprints);
    expect(fps.length).toBeGreaterThan(5);
    expect(fps.every((f) => /^[0-9a-f]{16}$/.test(f))).toBe(true);
    expect(JSON.stringify(fps)).not.toContain(env.SESSION_SECRET);
    expect(parseFingerprints(`${fps[0]}, nonsense ,${fps[1]}`).size).toBe(2);
  });

  it("never puts a value in a problem message", () => {
    const leaky = "THIS-VALUE-MUST-NOT-APPEAR-changeme";
    const { problems } = auditRuntime(
      stagingEnv({ SESSION_SECRET: leaky, NEXT_PUBLIC_X_TOKEN: leaky }),
    );
    expect(problems.length).toBeGreaterThan(0);
    expect(problems.join("\n")).not.toContain(leaky);
  });
});

describe("secret patterns", () => {
  it("finds real-looking credentials and ignores examples", () => {
    const names = (s: string) => findSecretPatterns(s).map((h) => h.name);
    expect(names(FAKE_DB_URL)).toHaveLength(1);
    expect(names("-----BEGIN RSA PRIVATE KEY-----")).toHaveLength(1);
    expect(names(["AKIA", "ABCDEFGHIJKLMNOP"].join(""))).toHaveLength(1);
    expect(names("postgresql://somatrix_app:PASSWORD@localhost:5432/somatrix")).toEqual([]);
    expect(names("postgresql://somatrix_app:pass@db.example.com:5432/somatrix")).toEqual([]);
  });
});

describe("check:launch-content", () => {
  it("finds markers, placeholders, invented claims and forbidden terms", () => {
    const text = [
      "<p>NEEDS LEGAL REVIEW</p>",
      "<p>Lorem ipsum dolor</p>",
      "<span>Photo to be added</span>",
      "<p>Book a video call</p>",
      "<p>Teleconsultation available</p>",
      "<p>Rated 4.9/5 by our clients</p>",
      "<p>5000+ happy patients</p>",
      "<p>98% recovery rate</p>",
      "<p>Read our testimonials</p>",
      "<p>Sample Practitioner 1</p>",
    ].join("\n");
    const ids = scanText("x.tsx", text).map((f) => f.rule.id);
    for (const id of [
      "marker",
      "lorem-ipsum",
      "photo-placeholder",
      "forbidden-term",
      "testimonial",
      "statistic",
      "sample-practitioner",
    ]) {
      expect(ids, id).toContain(id);
    }
    expect(ids.filter((i) => i === "forbidden-term")).toHaveLength(2);
  });

  it("does not flag normal copy", () => {
    const text =
      "<p>A physiotherapist visits you at home in Delhi NCR. Fees from Rs. 100.</p>\n<p>Dry cupping therapy</p>";
    expect(scanText("x.tsx", text)).toEqual([]);
  });

  it("ignores code comments but not strings, and honours explicit exemptions", () => {
    expect(
      scanText("x.ts", "// NEEDS CONFIRMATION later\n/* hijama */\nconst url = 'https://a.b';"),
    ).toEqual([]);
    expect(scanText("x.ts", 'const s = "NEEDS CONFIRMATION";')).toHaveLength(1);
    expect(scanText("x.txt", "# NEEDS CONFIRMATION")).toHaveLength(1);
    expect(
      scanText("x.ts", 'const s = "hijama"; // launch-content-allow: forbidden-term (guard)'),
    ).toEqual([]);
    expect(
      scanText(
        "x.ts",
        '/** launch-content-allow-file: forbidden-term (guard) */\nconst s = "hijama";',
      ),
    ).toEqual([]);
    expect(stripComments("a // b\nc").split("\n")).toHaveLength(2);
  });

  it("reports every photo slot without a photo", () => {
    const text =
      'export const PHOTO_SLOTS = {\n  "home-visit": {\n    src: null,\n  },\n  founders: {\n    src: "/photos/f.jpg",\n  },\n};';
    const f = photoSlotFindings("photoSlots.ts", text);
    expect(f).toHaveLength(1);
    expect(f[0]!.text).toContain("home-visit");
  });

  it("can be bypassed only in development or staging with the flag on", () => {
    expect(bypassAllowed("staging", "true")).toBe(true);
    expect(bypassAllowed("development", "true")).toBe(true);
    expect(bypassAllowed("production", "true")).toBe(false);
    expect(bypassAllowed("staging", "false")).toBe(false);
    expect(bypassAllowed(undefined, "true")).toBe(false);
  });

  it("the security.txt contact is a marked placeholder until replaced", () => {
    const text = readFileSync("public/.well-known/security.txt", "utf8");
    expect(text).toMatch(/^Contact: /m);
    expect(text).toMatch(/^Expires: /m);
    expect(scanText("public/.well-known/security.txt", text).map((f) => f.rule.id)).toContain(
      "marker",
    );
  });
});

describe("debug off in production (source rules)", () => {
  it("Prisma logs only warnings and errors as events, never queries", () => {
    const code = readFileSync("src/server/db.ts", "utf8");
    expect(code).toMatch(/emit: "event", level: "warn"/);
    expect(code).toMatch(/emit: "event", level: "error"/);
    expect(code).not.toMatch(/level: "(query|info)"|\$on\("query"/);
  });

  it("browser source maps are off", () => {
    expect(readFileSync("next.config.ts", "utf8")).toMatch(/productionBrowserSourceMaps: false/);
  });

  it("there are no debug, test or seed routes in the app", () => {
    const routes = walk("src/app")
      .map((p) => p.split("\\").join("/"))
      .filter((p) => /\/(page|route)\.(tsx?|dev\.tsx)$/.test(p));
    const suspicious = routes.filter((p) =>
      /\/(debug|test|tests|seed|dev|_debug|playground)(\/|$)/i.test(p),
    );
    expect(suspicious).toEqual([]);
    // Development-only pages use the .dev.tsx extension (not built outside development).
    const devPages = routes.filter((p) => p.endsWith(".dev.tsx"));
    expect(devPages).toEqual(["src/app/(public)/design-system/page.dev.tsx"]);
  });

  it("/public holds only files that are meant to be public", () => {
    const files = walk("public").map((p) =>
      p
        .split("\\")
        .join("/")
        .replace(/^public\//, ""),
    );
    expect(files.sort()).toEqual([".well-known/security.txt"]);
  });

  it("the build runs the release checks", () => {
    const pkg = JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8")) as {
      scripts: Record<string, string>;
    };
    expect(pkg.scripts.prebuild).toBe("npm run check:env && npm run check:launch-content");
    expect(pkg.scripts.postbuild).toBe("npm run check:bundle");
  });
});
