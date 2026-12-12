/**
 * Part 9: the receipt PDF as an HTTP response. Generated on the server for an
 * authorized request only; there is never a public file URL. no-store, so no
 * browser or proxy keeps a copy.
 */
import "server-only";

import { NextResponse } from "next/server";

import { renderTextPdf } from "@/lib/pdf/textPdf";
import type { ReceiptDTO } from "@/server/dto/customerVisit";

import { BUSINESS_DETAILS } from "./businessDetails";
import { receiptPdfLines } from "./receiptDocument";

const COMMON = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};

export function receiptPdfResponse(receipt: ReceiptDTO): Response {
  const bytes = renderTextPdf({
    title: `${BUSINESS_DETAILS.name} receipt ${receipt.reference}`,
    lines: receiptPdfLines(receipt, BUSINESS_DETAILS),
  });
  return new NextResponse(Buffer.from(bytes), {
    status: 200,
    headers: {
      ...COMMON,
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="somatrix-receipt-${receipt.reference}.pdf"`,
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}

export function receiptNotFoundResponse(): Response {
  return new NextResponse("Not found", {
    status: 404,
    headers: { ...COMMON, "Content-Type": "text/plain; charset=utf-8" },
  });
}
