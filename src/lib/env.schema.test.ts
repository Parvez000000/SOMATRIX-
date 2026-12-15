import { describe, expect, it } from "vitest";

import { EnvValidationError, isLocalAppUrl, parseServerEnv } from "./env.schema";

// Obviously fake values built at runtime so secret scanners stay quiet.
const fakeSecret = (ch: string, bytes = 32) => ch.repeat(bytes);
const fakeKey = Buffer.alloc(32, 7).toString("base64");

const devEnv = {
  APP_ENV: "development",
  NODE_ENV: "development",
  APP_URL: "http://localhost:3000",
  DATABASE_URL: "postgresql://user:pass@localhost:5432/somatrix_test",
  SESSION_SECRET: fakeSecret("s"),
  FIELD_ENCRYPTION_KEY: fakeKey,
  FIELD_ENCRYPTION_KEY_ID: "k1",
  PASSWORD_PEPPER: fakeSecret("p"),
};

const providerEnv = {
  EMAIL_API_KEY: "test-email-key",
  EMAIL_FROM: "SOMATRIX <no-reply@example.com>",
  STORAGE_ENDPOINT: "https://storage.example.com",
  STORAGE_BUCKET: "test-bucket",
  STORAGE_ACCESS_KEY: "test-access",
  STORAGE_SECRET_KEY: "test-secret",
  TURNSTILE_SECRET_KEY: "test-turnstile",
  CRON_SECRET: fakeSecret("c"),
  RATE_LIMIT_REDIS_URL: "rediss://default:pw@redis.example.com:6379",
  NEXT_PUBLIC_SUPPORT_PHONE: "+91 00000 00000",
  NEXT_PUBLIC_SUPPORT_EMAIL: "support@example.com",
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: "test-site-key",
  TRUSTED_IP_HEADER: "cf-connecting-ip",
};

const prodEnv = {
  ...devEnv,
  ...providerEnv,
  APP_ENV: "production",
  NODE_ENV: "production",
  APP_URL: "https://somatrix.example.com",
  DATABASE_URL: "postgresql://somatrix_app:pass@db.example.com:5432/somatrix?sslmode=verify-full",
};

function problemsFor(source: Record<string, string | undefined>): string[] {
  try {
    parseServerEnv(source);
  } catch (error) {
    expect(error).toBeInstanceOf(EnvValidationError);
    return (error as EnvValidationError).problems;
  }
  throw new Error("expected parseServerEnv to throw");
}

describe("parseServerEnv", () => {
  it("accepts a minimal development env and applies defaults", () => {
    const env = parseServerEnv(devEnv);
    expect(env.APP_ENV).toBe("development");
    expect(env.VISIT_NOTES_ENABLED).toBe(false);
    expect(env.ALLOW_PLACEHOLDER_CONTENT).toBe(false);
    expect(env.COVERAGE_MODE).toBe("block");
    expect(env.NEXT_PUBLIC_SITE_NAME).toBe("SOMATRIX");
    expect(env.isProduction).toBe(false);
    expect(env.EMAIL_API_KEY).toBeUndefined();
  });

  it("accepts a complete production env", () => {
    const env = parseServerEnv(prodEnv);
    expect(env.isProduction).toBe(true);
    expect(env.EMAIL_API_KEY).toBe("test-email-key");
  });

  it("returns a frozen object", () => {
    expect(Object.isFrozen(parseServerEnv(devEnv))).toBe(true);
  });

  it.each(Object.keys(devEnv))("rejects a missing %s", (key) => {
    const problems = problemsFor({ ...devEnv, [key]: undefined });
    expect(problems.some((p) => p.startsWith(key))).toBe(true);
  });

  it("treats an empty value as missing", () => {
    expect(problemsFor({ ...devEnv, SESSION_SECRET: "   " })).toContain(
      "SESSION_SECRET is required",
    );
  });

  it("rejects a SESSION_SECRET shorter than 32 bytes", () => {
    expect(problemsFor({ ...devEnv, SESSION_SECRET: fakeSecret("s", 31) })).toContain(
      "SESSION_SECRET must be at least 32 bytes long",
    );
  });

  it("rejects a short PASSWORD_PEPPER", () => {
    expect(problemsFor({ ...devEnv, PASSWORD_PEPPER: "short" })).toContain(
      "PASSWORD_PEPPER must be at least 32 bytes long",
    );
  });

  it.each([
    ["not base64", "!!!not-base64!!!"],
    ["16 bytes", Buffer.alloc(16).toString("base64")],
    ["33 bytes", Buffer.alloc(33).toString("base64")],
  ])("rejects a FIELD_ENCRYPTION_KEY that is %s", (_label, value) => {
    expect(problemsFor({ ...devEnv, FIELD_ENCRYPTION_KEY: value })).toContain(
      "FIELD_ENCRYPTION_KEY must be base64 that decodes to exactly 32 bytes",
    );
  });

  it("rejects an invalid key id", () => {
    expect(problemsFor({ ...devEnv, FIELD_ENCRYPTION_KEY_ID: "has spaces" })[0]).toMatch(
      /^FIELD_ENCRYPTION_KEY_ID/,
    );
  });

  it("rejects an unknown APP_ENV", () => {
    expect(problemsFor({ ...devEnv, APP_ENV: "prod" })[0]).toMatch(/^APP_ENV must be one of/);
  });

  it("rejects a non-postgres DATABASE_URL", () => {
    expect(problemsFor({ ...devEnv, DATABASE_URL: "mysql://localhost/db" })[0]).toMatch(
      /^DATABASE_URL/,
    );
  });

  it("rejects a boolean flag that is not true/false", () => {
    expect(problemsFor({ ...devEnv, VISIT_NOTES_ENABLED: "yes" })[0]).toMatch(
      /^VISIT_NOTES_ENABLED/,
    );
  });

  it("parses VISIT_NOTES_ENABLED=true", () => {
    expect(parseServerEnv({ ...devEnv, VISIT_NOTES_ENABLED: "true" }).VISIT_NOTES_ENABLED).toBe(
      true,
    );
  });

  it("only allows COVERAGE_MODE=block", () => {
    expect(problemsFor({ ...devEnv, COVERAGE_MODE: "allow" })[0]).toMatch(/^COVERAGE_MODE/);
  });

  it("validates provider values in development when they are set", () => {
    expect(problemsFor({ ...devEnv, STORAGE_ENDPOINT: "not a url" })[0]).toMatch(
      /^STORAGE_ENDPOINT/,
    );
  });

  it.each(["staging", "production"])("requires every provider key when APP_ENV=%s", (appEnv) => {
    const problems = problemsFor({
      ...devEnv,
      APP_ENV: appEnv,
      NODE_ENV: "production",
      APP_URL: "https://somatrix.example.com",
    });
    for (const key of Object.keys(providerEnv)) {
      expect(problems.some((p) => p.startsWith(key))).toBe(true);
    }
  });

  it("allows placeholder content in development and staging", () => {
    expect(
      parseServerEnv({ ...devEnv, ALLOW_PLACEHOLDER_CONTENT: "true" }).ALLOW_PLACEHOLDER_CONTENT,
    ).toBe(true);
    expect(
      parseServerEnv({ ...prodEnv, APP_ENV: "staging", ALLOW_PLACEHOLDER_CONTENT: "true" })
        .ALLOW_PLACEHOLDER_CONTENT,
    ).toBe(true);
  });

  it("refuses placeholder content in production", () => {
    expect(problemsFor({ ...prodEnv, ALLOW_PLACEHOLDER_CONTENT: "true" })).toContain(
      "ALLOW_PLACEHOLDER_CONTENT may be true only when APP_ENV is development or staging",
    );
  });

  it("requires https and NODE_ENV=production in production", () => {
    const problems = problemsFor({
      ...prodEnv,
      APP_URL: "http://x.example.com",
      NODE_ENV: "development",
    });
    expect(problems).toContain("APP_URL must use https when APP_ENV is production");
    expect(problems).toContain("NODE_ENV must be production when APP_ENV is production");
  });

  it("reports every problem at once", () => {
    expect(problemsFor({}).length).toBeGreaterThanOrEqual(Object.keys(devEnv).length);
  });

  it("never includes a variable's value in the error message", () => {
    const leaky = "THIS-VALUE-MUST-NOT-APPEAR";
    const source = {
      ...prodEnv,
      SESSION_SECRET: leaky,
      PASSWORD_PEPPER: leaky,
      FIELD_ENCRYPTION_KEY: leaky,
      DATABASE_URL: `mysql://${leaky}`,
      APP_ENV: leaky,
      CRON_SECRET: leaky,
      EMAIL_FROM: leaky,
      VISIT_NOTES_ENABLED: leaky,
    };
    try {
      parseServerEnv(source);
      throw new Error("expected to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(EnvValidationError);
      expect((error as Error).message).not.toContain(leaky);
    }
  });

  it("requires TLS on the database connection outside development", () => {
    const noSsl = {
      ...prodEnv,
      DATABASE_URL: "postgresql://somatrix_app:pass@db.example.com/somatrix",
    };
    expect(problemsFor(noSsl).join("\n")).toMatch(/DATABASE_URL must set sslmode/);
    expect(
      problemsFor({ ...noSsl, APP_ENV: "staging", NODE_ENV: "production" }).join("\n"),
    ).toMatch(/sslmode/);
    expect(() => parseServerEnv({ ...devEnv, DATABASE_URL: noSsl.DATABASE_URL })).not.toThrow();
  });

  it("rejects the postgres superuser login outside development", () => {
    const su = {
      ...prodEnv,
      DATABASE_URL: "postgresql://postgres:pass@db.example.com/somatrix?sslmode=require",
    };
    expect(problemsFor(su).join("\n")).toMatch(/least-privilege app role/);
  });

  it("parses retired encryption keys and rejects malformed ones", () => {
    const old = Buffer.alloc(32, 9).toString("base64");
    const env = parseServerEnv({ ...devEnv, FIELD_ENCRYPTION_OLD_KEYS: `k0:${old}` });
    expect(env.FIELD_ENCRYPTION_OLD_KEYS).toBe(`k0:${old}`);
    for (const bad of ["k0", `k0:${old}:x`, "k0:short", `k0:${old},k0:${old}`, `bad id:${old}`]) {
      expect(problemsFor({ ...devEnv, FIELD_ENCRYPTION_OLD_KEYS: bad })[0]).toMatch(
        /^FIELD_ENCRYPTION_OLD_KEYS/,
      );
    }
    expect(problemsFor({ ...devEnv, FIELD_ENCRYPTION_OLD_KEYS: `k1:${old}` })[0]).toMatch(
      /must not reuse/,
    );
  });

  describe("Part 11 settings", () => {
    it("requires a trusted client IP header outside development", () => {
      expect(problemsFor({ ...prodEnv, TRUSTED_IP_HEADER: undefined })).toContain(
        "TRUSTED_IP_HEADER must name the client IP header set by your host outside development",
      );
      expect(problemsFor({ ...prodEnv, TRUSTED_IP_HEADER: "x-client-says" })[0]).toMatch(
        /^TRUSTED_IP_HEADER must be one of/,
      );
      expect(parseServerEnv(devEnv).TRUSTED_IP_HEADER).toBe("none");
      expect(parseServerEnv({ ...prodEnv, TRUSTED_PROXY_HOPS: "2" }).TRUSTED_PROXY_HOPS).toBe(2);
      expect(problemsFor({ ...prodEnv, TRUSTED_PROXY_HOPS: "9" })).toContain(
        "TRUSTED_PROXY_HOPS must be a whole number from 1 to 5",
      );
    });

    it("requires https for staging", () => {
      expect(
        problemsFor({ ...prodEnv, APP_ENV: "staging", APP_URL: "http://staging.example.com" }),
      ).toContain("APP_URL must use https when APP_ENV is staging");
    });

    it("needs a token for an Upstash REST URL", () => {
      expect(
        problemsFor({ ...prodEnv, RATE_LIMIT_REDIS_URL: "https://eu1-x.upstash.io" }),
      ).toContain(
        "RATE_LIMIT_REDIS_TOKEN is required when RATE_LIMIT_REDIS_URL is an https:// URL",
      );
      expect(
        parseServerEnv({
          ...prodEnv,
          RATE_LIMIT_REDIS_URL: "https://eu1-x.upstash.io",
          RATE_LIMIT_REDIS_TOKEN: "t".repeat(20),
        }).RATE_LIMIT_REDIS_URL,
      ).toBe("https://eu1-x.upstash.io");
    });

    it("allows the local Turnstile stand-in only in development", () => {
      const url = "http://localhost:3101/siteverify";
      expect(parseServerEnv({ ...devEnv, TURNSTILE_VERIFY_URL: url }).TURNSTILE_VERIFY_URL).toBe(
        url,
      );
      expect(problemsFor({ ...prodEnv, TURNSTILE_VERIFY_URL: url })).toContain(
        "TURNSTILE_VERIFY_URL may be set only when APP_ENV is development",
      );
      expect(problemsFor({ ...devEnv, TURNSTILE_VERIFY_URL: "https://evil.example/" })).toContain(
        "TURNSTILE_VERIFY_URL must be a http://localhost:<port>/ URL",
      );
    });

    it("treats Google sign-in keys as optional, but only as a pair", () => {
      const id = "1234-abcdef.apps.googleusercontent.com";
      const secret = "GOCSPX-abcdefghijklmnopqrstuvwx";
      expect(parseServerEnv(prodEnv).GOOGLE_CLIENT_ID).toBeUndefined();
      const both = parseServerEnv({
        ...prodEnv,
        GOOGLE_CLIENT_ID: id,
        GOOGLE_CLIENT_SECRET: secret,
      });
      expect(both.GOOGLE_CLIENT_ID).toBe(id);
      const pair =
        "GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set together (or both left empty)";
      expect(problemsFor({ ...prodEnv, GOOGLE_CLIENT_ID: id })).toContain(pair);
      expect(problemsFor({ ...devEnv, GOOGLE_CLIENT_SECRET: secret })).toContain(pair);
      expect(
        problemsFor({ ...prodEnv, GOOGLE_CLIENT_ID: "my-app", GOOGLE_CLIENT_SECRET: secret }),
      ).toContain("GOOGLE_CLIENT_ID must look like 1234-abc.apps.googleusercontent.com");
    });

    it("allows the local Google stand-in only in development", () => {
      const url = "http://localhost:3102";
      expect(parseServerEnv({ ...devEnv, GOOGLE_OAUTH_TEST_URL: url }).GOOGLE_OAUTH_TEST_URL).toBe(
        url,
      );
      expect(problemsFor({ ...prodEnv, GOOGLE_OAUTH_TEST_URL: url })).toContain(
        "GOOGLE_OAUTH_TEST_URL may be set only when APP_ENV is development",
      );
      expect(
        problemsFor({ ...devEnv, GOOGLE_OAUTH_TEST_URL: "https://accounts.evil.example" }),
      ).toContain("GOOGLE_OAUTH_TEST_URL must be a http://localhost:<port> URL");
    });

    it("allows APP_ENV=development only with a local APP_URL (Part 14, F-05)", () => {
      const message =
        "APP_ENV=development is allowed only with a local APP_URL (localhost or a private network address)";
      for (const url of [
        "https://somatrix.in",
        "http://203.0.113.5:3000",
        "https://staging.example.com",
      ]) {
        expect(problemsFor({ ...devEnv, APP_URL: url }), url).toContain(message);
      }
      for (const url of [
        "http://localhost:3100",
        "http://127.0.0.1:3000",
        "http://192.168.1.20:3000",
        "http://10.0.0.5:3000",
        "http://172.20.1.1:3000",
        "http://somatrix.localhost:3000",
        "http://[::1]:3000",
      ]) {
        expect(isLocalAppUrl(url), url).toBe(true);
      }
      expect(isLocalAppUrl("http://172.32.0.1")).toBe(false);
      expect(isLocalAppUrl("not a url")).toBe(false);
    });

    it("refuses wildcard CORS origins", () => {
      expect(problemsFor({ ...prodEnv, CORS_ALLOWED_ORIGINS: "*" })[0]).toMatch(
        /^CORS_ALLOWED_ORIGINS must be/,
      );
    });
  });
});
