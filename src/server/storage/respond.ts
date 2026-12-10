/**
 * Turns an authorized, logged object into a response: a redirect to a
 * presigned URL that expires in minutes, or (development and tests only)
 * the bytes themselves with headers that stop the browser from treating
 * them as anything else.
 */
import "server-only";

import { NextResponse } from "next/server";

import type { OpenedObject } from "./index";

const COMMON = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};

export function objectResponse(opened: OpenedObject): Response {
  if (opened.kind === "redirect") {
    return new NextResponse(null, { status: 303, headers: { ...COMMON, Location: opened.url } });
  }
  const { bytes, contentType } = opened.object;
  const pdf = contentType === "application/pdf";
  return new NextResponse(Buffer.from(bytes), {
    status: 200,
    headers: {
      ...COMMON,
      "Content-Type": contentType,
      "Content-Disposition": `${pdf ? "attachment" : "inline"}; filename="document.${pdf ? "pdf" : contentType === "image/png" ? "png" : "jpg"}"`,
      "Content-Security-Policy": "default-src 'none'; img-src 'self'; sandbox",
    },
  });
}

export function notFoundResponse(): Response {
  return new NextResponse("Not found", { status: 404, headers: COMMON });
}
