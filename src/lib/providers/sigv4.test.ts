import { describe, expect, it } from "vitest";

import { presignUrl, signedHeaders, uriEncode } from "./sigv4";

const creds = {
  accessKey: "AKIAIOSFODNN7EXAMPLE",
  secretKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
  region: "us-east-1",
};

describe("AWS Signature Version 4", () => {
  it("matches the published presigned URL example", () => {
    // From the AWS S3 documentation "Authenticating Requests: Using Query Parameters".
    const url = presignUrl({
      method: "GET",
      protocol: "https:",
      host: "examplebucket.s3.amazonaws.com",
      path: "/test.txt",
      creds,
      expiresInSeconds: 86400,
      now: new Date("2013-05-24T00:00:00Z"),
    });
    expect(url).toBe(
      "https://examplebucket.s3.amazonaws.com/test.txt?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20130524%2Fus-east-1%2Fs3%2Faws4_request&X-Amz-Date=20130524T000000Z&X-Amz-Expires=86400&X-Amz-SignedHeaders=host&X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404",
    );
  });

  it("puts the short expiry and response headers inside the signature", () => {
    const url = new URL(
      presignUrl({
        method: "GET",
        protocol: "https:",
        host: "storage.example.invalid",
        path: "/bucket/cred/abc.pdf",
        creds,
        expiresInSeconds: 300,
        now: new Date("2026-12-10T00:00:00Z"),
        extraQuery: { "response-content-disposition": 'attachment; filename="document.pdf"' },
      }),
    );
    expect(url.searchParams.get("X-Amz-Expires")).toBe("300");
    expect(url.searchParams.get("response-content-disposition")).toBe(
      'attachment; filename="document.pdf"',
    );
    expect(url.searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]{64}$/);
  });

  it("signs PUT requests with the body hash", () => {
    const h = signedHeaders({
      method: "PUT",
      host: "storage.example.invalid",
      path: "/bucket/cred/abc.pdf",
      creds,
      body: new Uint8Array([1, 2, 3]),
      contentType: "application/pdf",
      now: new Date("2026-12-10T00:00:00Z"),
    });
    expect(h.authorization).toMatch(
      /^AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE\/20261210\/us-east-1\/s3\/aws4_request, SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/,
    );
    expect(h["x-amz-content-sha256"]).toBe(
      "039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81",
    );
  });

  it("encodes like RFC 3986", () => {
    expect(uriEncode("a b/c!'()*", true)).toBe("a%20b/c%21%27%28%29%2A");
  });
});
