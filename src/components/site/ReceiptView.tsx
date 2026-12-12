import type { ReactNode } from "react";

import { safeHref } from "@/lib/security/safeUrl";
import type { ReceiptDTO } from "@/server/dto/customerVisit";
import type { BusinessDetails } from "@/server/receipts/businessDetails";
import { credentialLine, RECEIPT_NOTE, receiptRows } from "@/server/receipts/receiptDocument";

import { PrintButton } from "./PrintButton";

/**
 * Part 9: a printable receipt for a completed visit. The same wording is used
 * for the PDF (src/server/receipts/receiptDocument.ts).
 */
export function ReceiptView({
  receipt: r,
  business,
  pdfHref,
  backLink,
}: {
  receipt: ReceiptDTO;
  business: BusinessDetails;
  pdfHref: string;
  backLink: ReactNode;
}) {
  return (
    <div className="space-y-8">
      <div data-print-hide className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <PrintButton />
        <a href={safeHref(pdfHref)} download className="font-semibold text-sage-700 underline">
          Download as PDF
        </a>
        {backLink}
      </div>
      <article
        aria-labelledby="receipt-title"
        className="max-w-2xl rounded-lg border border-line bg-paper p-6 sm:p-8 print:border-0 print:p-0"
      >
        <p className="font-serif text-2xl font-semibold">{business.name}</p>
        <p className="text-muted">Care That Comes to You.</p>
        <h2 id="receipt-title" className="mt-6 text-2xl">
          Receipt
        </h2>
        <dl className="mt-4 grid gap-x-8 gap-y-3 sm:grid-cols-[12rem_1fr]">
          {receiptRows(r).map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="font-bold">{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
          {r.practitioner.credentials.length ? (
            <>
              <dt className="font-bold">Verified credentials</dt>
              <dd>
                <ul className="space-y-1">
                  {r.practitioner.credentials.map((c, i) => (
                    <li key={i}>{credentialLine(c)}</li>
                  ))}
                </ul>
              </dd>
            </>
          ) : null}
        </dl>
        <div className="mt-8 border-t border-line pt-4 text-sm">
          <p className="font-bold">Issued by</p>
          <p>
            {business.name}: {business.legalName}
          </p>
          <p>{business.address}</p>
          <p>
            Phone: {business.phone} · Email: {business.email}
          </p>
          <p>{business.gst}</p>
          <p className="mt-3 text-muted">{RECEIPT_NOTE}</p>
        </div>
      </article>
    </div>
  );
}
