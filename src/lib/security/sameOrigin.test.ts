import { describe, expect, it } from "vitest";
import { CSRF_HEADER_VALUE, isTrustedRouteRequest } from "./sameOrigin";

import { isSameOriginRequest } from "./sameOrigin";

const APP = "https://somatrix.example";

describe("same-origin (CSRF) check", () => {
  it("accepts this site's origin", () => {
    expect(isSameOriginRequest({ origin: APP, secFetchSite: "same-origin" }, APP)).toBe(true);
  });
  it("rejects other origins, null and look-alikes", () => {
    expect(
      isSameOriginRequest({ origin: "https://evil.example", secFetchSite: "cross-site" }, APP),
    ).toBe(false);
    expect(isSameOriginRequest({ origin: "null", secFetchSite: null }, APP)).toBe(false);
    expect(
      isSameOriginRequest(
        { origin: "https://somatrix.example.evil.example", secFetchSite: null },
        APP,
      ),
    ).toBe(false);
    expect(
      isSameOriginRequest({ origin: "http://somatrix.example", secFetchSite: null }, APP),
    ).toBe(false);
  });
  it("falls back to Fetch Metadata when Origin is missing", () => {
    expect(isSameOriginRequest({ origin: null, secFetchSite: "same-origin" }, APP)).toBe(true);
    expect(isSameOriginRequest({ origin: null, secFetchSite: "cross-site" }, APP)).toBe(false);
    expect(isSameOriginRequest({ origin: null, secFetchSite: null }, APP)).toBe(false);
  });
});

describe("route handler CSRF check (Part 10)", () => {
  const ok = {
    origin: APP,
    secFetchSite: "same-origin",
    host: "somatrix.example",
    forwardedHost: null,
    csrfHeader: CSRF_HEADER_VALUE,
  };
  it("accepts this site with the custom header", () => {
    expect(isTrustedRouteRequest(ok, APP)).toBe(true);
    expect(
      isTrustedRouteRequest(
        { ...ok, host: "internal:3000", forwardedHost: "somatrix.example" },
        APP,
      ),
    ).toBe(true);
  });
  it("rejects a missing header, a wrong host or another origin", () => {
    expect(isTrustedRouteRequest({ ...ok, csrfHeader: null }, APP)).toBe(false);
    expect(isTrustedRouteRequest({ ...ok, csrfHeader: "0" }, APP)).toBe(false);
    expect(isTrustedRouteRequest({ ...ok, host: "evil.example" }, APP)).toBe(false);
    expect(isTrustedRouteRequest({ ...ok, forwardedHost: "evil.example" }, APP)).toBe(false);
    expect(
      isTrustedRouteRequest(
        { ...ok, origin: "https://evil.example", secFetchSite: "cross-site" },
        APP,
      ),
    ).toBe(false);
  });
});
