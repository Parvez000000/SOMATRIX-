import { describe, expect, it } from "vitest";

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
