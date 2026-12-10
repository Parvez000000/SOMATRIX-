/** A practitioner's credentials, shown read-only (practitioner's own page). */
import type { CredentialDTO } from "@/server/dto/practitioner";
import { formatIst } from "@/lib/utils/time";

export const CREDENTIAL_TYPE_LABELS = {
  IDENTITY: "Identity",
  QUALIFICATION: "Qualification",
  REGISTRATION: "Registration",
  TRAINING: "Training",
} as const;

export const EXPIRY_LABELS = {
  NO_EXPIRY: "No expiry date",
  VALID: "In date",
  EXPIRING_SOON: "Expires within 30 days",
  EXPIRED: "Expired",
} as const;

export function CredentialSummary({ c }: { c: CredentialDTO }) {
  return (
    <>
      <p className="text-lg font-semibold">
        {CREDENTIAL_TYPE_LABELS[c.type]}: {c.title}
      </p>
      <p>
        {c.issuer}
        {c.number ? ` · No. ${c.number}` : ""}
      </p>
      <p className="text-[#596459]">
        {c.issuedAt ? `Issued ${c.issuedAt} · ` : ""}
        {c.expiresAt ? `Valid until ${c.expiresAt} · ` : ""}
        {c.expiry === "EXPIRED" || c.expiry === "EXPIRING_SOON" ? (
          <strong className="text-[#7A5200]">{EXPIRY_LABELS[c.expiry]}</strong>
        ) : (
          EXPIRY_LABELS[c.expiry]
        )}
        {" · "}
        {c.verifiedAt
          ? `Verified ${formatIst(c.verifiedAt)}${c.verifiedByName ? ` by ${c.verifiedByName}` : ""}`
          : "Not verified"}
        {c.isRequired ? " · Required" : ""}
        {c.showToCustomers ? " · Shown to customers" : ""}
      </p>
    </>
  );
}

export function DocumentLinks({ c }: { c: CredentialDTO }) {
  if (c.documentCount === 0) return null;
  return (
    <ul className="mt-2 flex flex-wrap gap-4">
      {Array.from({ length: c.documentCount }, (_, i) => (
        <li key={i}>
          {/* A plain link: the server checks access, logs the view and issues a short-lived link. */}
          <a
            className="inline-flex min-h-11 items-center text-[#3E5849] underline"
            href={`/api/files/credential/${c.id}/${i}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            View document {i + 1}
          </a>
        </li>
      ))}
    </ul>
  );
}
