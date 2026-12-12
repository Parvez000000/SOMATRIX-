import { describe, expect, it } from "vitest";

import { clientIpFrom } from "./clientIp";

const h = (values: Record<string, string>) => ({
  get: (name: string) => values[name.toLowerCase()] ?? null,
});

describe("clientIpFrom", () => {
  it("reads nothing when no proxy is configured", () => {
    expect(clientIpFrom(h({ "x-forwarded-for": "203.0.113.9" }), { header: "none", hops: 1 })).toBe(
      null,
    );
  });

  it("reads only the configured header and ignores client-sent ones", () => {
    const headers = h({ "x-forwarded-for": "1.1.1.1", "cf-connecting-ip": "203.0.113.7" });
    expect(clientIpFrom(headers, { header: "cf-connecting-ip", hops: 1 })).toBe("203.0.113.7");
    expect(
      clientIpFrom(h({ "x-real-ip": "1.1.1.1" }), { header: "cf-connecting-ip", hops: 1 }),
    ).toBe(null);
  });

  it("takes the x-forwarded-for entry added by the trusted proxies, not the client's", () => {
    const headers = h({ "x-forwarded-for": "6.6.6.6, 198.51.100.4, 10.0.0.2" });
    expect(clientIpFrom(headers, { header: "x-forwarded-for", hops: 1 })).toBe("10.0.0.2");
    expect(clientIpFrom(headers, { header: "x-forwarded-for", hops: 2 })).toBe("198.51.100.4");
    expect(
      clientIpFrom(h({ "x-forwarded-for": "10.0.0.2" }), { header: "x-forwarded-for", hops: 2 }),
    ).toBe(null);
  });

  it("accepts IPv6 and strips ports, rejects junk", () => {
    expect(
      clientIpFrom(h({ "x-real-ip": "[2001:DB8::1]:443" }), { header: "x-real-ip", hops: 1 }),
    ).toBe("2001:db8::1");
    expect(
      clientIpFrom(h({ "x-real-ip": "203.0.113.5:8080" }), { header: "x-real-ip", hops: 1 }),
    ).toBe("203.0.113.5");
    expect(clientIpFrom(h({ "x-real-ip": "<script>" }), { header: "x-real-ip", hops: 1 })).toBe(
      null,
    );
    expect(
      clientIpFrom(h({ "x-real-ip": "a".repeat(2000) }), { header: "x-real-ip", hops: 1 }),
    ).toBe(null);
  });
});
