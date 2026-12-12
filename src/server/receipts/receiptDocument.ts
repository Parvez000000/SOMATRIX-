/**
 * The receipt's wording, shared by the printable page and the PDF. Pure, so
 * it is unit tested. Travel is included in the fee and never a separate line.
 */
import type { PdfLine } from "@/lib/pdf/textPdf";
import { formatRupees } from "@/lib/utils/money";
import { formatDateLong, formatIst, istDateString } from "@/lib/utils/time";
import type { ReceiptDTO } from "@/server/dto/customerVisit";

import type { BusinessDetails } from "./businessDetails";

export const PAYMENT_METHOD_LABELS = { CASH: "Cash", UPI: "UPI", OTHER: "Other" } as const;

export const RECEIPT_NOTE =
  "Payment receipt for a home visit. Travel is included in the fee. This is not a tax invoice (GST and invoice rules NEEDS CONFIRMATION).";

export function credentialLine(c: ReceiptDTO["practitioner"]["credentials"][number]): string {
  return `${c.title}, ${c.issuer}${c.number ? `, No. ${c.number}` : ""}`;
}

/** Label/value rows, in order. */
export function receiptRows(r: ReceiptDTO): [string, string][] {
  return [
    ["Reference", r.reference],
    ["Visit date", formatDateLong(istDateString(r.visitDate))],
    ["Service", r.serviceName],
    ["Practitioner", r.practitioner.displayName],
    ["Amount paid", `${formatRupees(r.amountPaise)} (travel included)`],
    ["Paid by", PAYMENT_METHOD_LABELS[r.paymentMethod]],
    ["Payment recorded", formatIst(r.collectedAt)],
  ];
}

export function receiptPdfLines(r: ReceiptDTO, business: BusinessDetails): PdfLine[] {
  const lines: PdfLine[] = [
    { text: business.name, size: 22, bold: true },
    { text: "Care That Comes to You.", size: 11 },
    { text: "Receipt", size: 16, bold: true, gapBefore: 18 },
  ];
  for (const [label, value] of receiptRows(r)) {
    lines.push({ text: label, size: 10, bold: true, gapBefore: 6 });
    lines.push({ text: value, size: 12 });
  }
  if (r.practitioner.credentials.length) {
    lines.push({
      text: "Practitioner credentials verified by SOMATRIX",
      size: 10,
      bold: true,
      gapBefore: 6,
    });
    for (const c of r.practitioner.credentials) lines.push({ text: credentialLine(c), size: 11 });
  }
  lines.push(
    { text: "Issued by", size: 10, bold: true, gapBefore: 18 },
    { text: `${business.name}: ${business.legalName}`, size: 11 },
    { text: business.address, size: 11 },
    { text: `Phone: ${business.phone}  Email: ${business.email}`, size: 11 },
    { text: business.gst, size: 11 },
    { text: RECEIPT_NOTE, size: 9, gapBefore: 14 },
  );
  return lines;
}
