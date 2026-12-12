/**
 * SOMATRIX's own details printed on receipts (Part 9). Every value here is a
 * placeholder until the founders confirm it (docs/PLACEHOLDERS.md). Do not
 * replace these with invented details.
 *
 * TODO(founders): confirm the GST position and invoice rules with an
 * accountant (whether SOMATRIX must register for GST, whether these documents
 * must be tax invoices, numbering rules, and who issues them: SOMATRIX or the
 * practitioner). Until then the document is a payment receipt only.
 */
import { publicEnv } from "@/lib/public-env";

export interface BusinessDetails {
  name: string;
  legalName: string;
  address: string;
  gst: string;
  phone: string;
  email: string;
}

export const BUSINESS_DETAILS: BusinessDetails = Object.freeze({
  name: publicEnv.NEXT_PUBLIC_SITE_NAME,
  legalName: "Legal entity name (NEEDS CONFIRMATION)",
  address: "Registered address, Delhi (NEEDS CONFIRMATION)",
  gst: "GST details: to be confirmed with an accountant (NEEDS CONFIRMATION)",
  // launch-content-allow: marker (fallbacks for development only; both values are required in staging and production)
  phone: publicEnv.NEXT_PUBLIC_SUPPORT_PHONE ?? "Support phone (NEEDS CONFIRMATION)",
  email: publicEnv.NEXT_PUBLIC_SUPPORT_EMAIL ?? "Support email (NEEDS CONFIRMATION)", // launch-content-allow: marker
});
