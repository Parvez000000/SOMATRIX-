/**
 * AWS Signature Version 4 for S3-compatible storage. Pure (node:crypto only),
 * so it is unit tested against the published AWS example.
 */
import { createHash, createHmac } from "node:crypto";

const sha256Hex = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");
const hmac = (key: string | Buffer, data: string) =>
  createHmac("sha256", key).update(data).digest();

/** RFC 3986 encoding, as SigV4 requires. */
export function uriEncode(value: string, keepSlash = false): string {
  const encoded = encodeURIComponent(value).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return keepSlash ? encoded.replace(/%2F/g, "/") : encoded;
}

function amzDates(now: Date): { amzDate: string; day: string } {
  const amzDate = now
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
  return { amzDate, day: amzDate.slice(0, 8) };
}

export interface SigV4Credentials {
  accessKey: string;
  secretKey: string;
  region: string;
}

function signingKey(secret: string, day: string, region: string): Buffer {
  const kDate = hmac(`AWS4${secret}`, day);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, "s3");
  return hmac(kService, "aws4_request");
}

/**
 * A presigned URL (query-string authentication). `path` is the already
 * encoded canonical path, e.g. "/bucket/key".
 */
export function presignUrl(args: {
  method: "GET";
  protocol: string;
  host: string;
  path: string;
  creds: SigV4Credentials;
  expiresInSeconds: number;
  now: Date;
  extraQuery?: Record<string, string>;
}): string {
  const { amzDate, day } = amzDates(args.now);
  const scope = `${day}/${args.creds.region}/s3/aws4_request`;
  const query: Record<string, string> = {
    ...args.extraQuery,
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${args.creds.accessKey}/${scope}`,
    "X-Amz-Date": amzDate,
    "X-Amz-Expires": String(args.expiresInSeconds),
    "X-Amz-SignedHeaders": "host",
  };
  const canonicalQuery = Object.keys(query)
    .sort()
    .map((k) => `${uriEncode(k)}=${uriEncode(query[k]!)}`)
    .join("&");
  const canonicalRequest = [
    args.method,
    args.path,
    canonicalQuery,
    `host:${args.host}\n`,
    "host",
    "UNSIGNED-PAYLOAD",
  ].join("\n");
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256Hex(canonicalRequest)].join("\n");
  const signature = createHmac("sha256", signingKey(args.creds.secretKey, day, args.creds.region))
    .update(stringToSign)
    .digest("hex");
  return `${args.protocol}//${args.host}${args.path}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

/** Headers for a signed request with a body (used for PUT). */
export function signedHeaders(args: {
  method: "PUT";
  host: string;
  path: string;
  creds: SigV4Credentials;
  body: Uint8Array;
  contentType: string;
  now: Date;
}): Record<string, string> {
  const { amzDate, day } = amzDates(args.now);
  const scope = `${day}/${args.creds.region}/s3/aws4_request`;
  const payloadHash = sha256Hex(args.body);
  const headers: Record<string, string> = {
    "content-type": args.contentType,
    host: args.host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
  };
  const names = Object.keys(headers).sort();
  const canonicalRequest = [
    args.method,
    args.path,
    "",
    names.map((n) => `${n}:${headers[n]}\n`).join(""),
    names.join(";"),
    payloadHash,
  ].join("\n");
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256Hex(canonicalRequest)].join("\n");
  const signature = createHmac("sha256", signingKey(args.creds.secretKey, day, args.creds.region))
    .update(stringToSign)
    .digest("hex");
  return {
    "content-type": headers["content-type"]!,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
    authorization: `AWS4-HMAC-SHA256 Credential=${args.creds.accessKey}/${scope}, SignedHeaders=${names.join(";")}, Signature=${signature}`,
  };
}
