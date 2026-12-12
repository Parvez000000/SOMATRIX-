import { describe, expect, it } from "vitest";

import { parseOriginList } from "@/lib/env.schema";

import { corsHeadersFor } from "./cors";

const LIST = ["https://partner.example"];

describe("corsHeadersFor", () => {
  it("allows only an exact origin on the list, echoing it (never *)", () => {
    const d = corsHeadersFor("https://partner.example", LIST, {
      methods: ["GET"],
      credentials: true,
    });
    expect(d.allowed).toBe(true);
    expect(d.headers["Access-Control-Allow-Origin"]).toBe("https://partner.example");
    expect(d.headers["Access-Control-Allow-Credentials"]).toBe("true");
  });

  it("gives nothing to other, null or look-alike origins", () => {
    for (const origin of [
      "https://evil.example",
      "null",
      null,
      "https://partner.example.evil.example",
      "http://partner.example",
      "*",
    ]) {
      const d = corsHeadersFor(origin, LIST, { methods: ["GET"], credentials: true });
      expect(d.allowed).toBe(false);
      expect(d.headers["Access-Control-Allow-Origin"]).toBeUndefined();
      expect(d.headers["Access-Control-Allow-Credentials"]).toBeUndefined();
    }
  });

  it("answers preflight with explicit methods", () => {
    const d = corsHeadersFor("https://partner.example", LIST, {
      methods: ["POST"],
      preflight: true,
    });
    expect(d.headers["Access-Control-Allow-Methods"]).toBe("POST");
  });

  it("the env allowlist refuses wildcards and paths", () => {
    expect(parseOriginList("https://a.example,https://b.example")).toEqual([
      "https://a.example",
      "https://b.example",
    ]);
    expect(parseOriginList("*")).toBeNull();
    expect(parseOriginList("https://*.example")).toBeNull();
    expect(parseOriginList("https://a.example/path")).toBeNull();
  });
});
