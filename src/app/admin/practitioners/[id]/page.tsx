import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { Checkbox, Field, FileField, Form, Hidden, TextArea } from "@/components/forms/Form";
import { Select } from "@/components/forms/Select";
import { Loading, PageShell } from "@/components/PageShell";
import { ROLE_LABELS, SignedInBar } from "@/components/SignedInBar";
import { AvailabilityEditor } from "@/components/staff/AvailabilityEditor";
import { CredentialSummary, DocumentLinks } from "@/components/staff/CredentialList";
import { formatIst } from "@/lib/utils/time";
import { requireRoleOr404 } from "@/server/auth/session";
import type { CredentialDTO } from "@/server/dto/practitioner";
import { NotFoundError } from "@/server/errors";
import { PRACTITIONER_STATUS_LABELS, VERIFY_BLOCKERS } from "@/server/practitioners/status";
import { getPractitionerRecord } from "@/server/repositories/practitioners";
import { listServicesForAdmin } from "@/server/repositories/services";

import {
  addCredentialAction,
  addPinsAction,
  approveServiceAction,
  changeStatusAction,
  removePinAction,
  revokeApprovalAction,
  updateCredentialAction,
  updateProfileAction,
  uploadDocumentAction,
  uploadPhotoAction,
  verifyCredentialAction,
} from "../actions";

const TYPE_OPTIONS = [
  { value: "QUALIFICATION", label: "Qualification" },
  { value: "REGISTRATION", label: "Registration (council, number, validity)" },
  { value: "TRAINING", label: "Training (for example dry cupping)" },
  { value: "IDENTITY", label: "Identity" },
];

export default function PractitionerRecordPage(props: PageProps<"/admin/practitioners/[id]">) {
  return (
    <Suspense fallback={<Loading />}>
      <Record params={props.params} />
    </Suspense>
  );
}

function CredentialFields({ c }: { c?: CredentialDTO }) {
  return (
    <>
      <Select name="type" label="Type" options={TYPE_OPTIONS} defaultValue={c?.type} />
      <Field
        name="title"
        label="Title"
        defaultValue={c?.title}
        helper="Exactly as on the document, for example the degree or registration name."
      />
      <Field
        name="issuer"
        label="Issued by"
        defaultValue={c?.issuer}
        helper="University, council or training body."
      />
      <Field name="number" label="Number" defaultValue={c?.number ?? undefined} required={false} />
      <Field
        name="issuedAt"
        label="Issue date"
        type="date"
        defaultValue={c?.issuedAt ?? undefined}
        required={false}
      />
      <Field
        name="expiresAt"
        label="Valid until"
        type="date"
        defaultValue={c?.expiresAt ?? undefined}
        required={false}
        helper="For a registration, the validity date where one applies."
      />
      <Checkbox
        name="isRequired"
        label="Required: if it expires, the practitioner cannot be assigned"
        defaultChecked={c ? c.isRequired : true}
      />
      <Checkbox
        name="showToCustomers"
        label="Show to customers once verified"
        defaultChecked={c?.showToCustomers ?? false}
      />
    </>
  );
}

async function Record({ params }: { params: PageProps<"/admin/practitioners/[id]">["params"] }) {
  const { session, actor } = await requireRoleOr404(["ADMIN"]);
  const { id } = await params;
  let record;
  try {
    record = await getPractitionerRecord(actor, id);
  } catch (err) {
    if (err instanceof NotFoundError) notFound();
    throw err;
  }
  const services = (await listServicesForAdmin(actor)).filter(
    (s) => !record.approvals.some((a) => a.serviceId === s.id && a.revokedAt === null),
  );
  const self = record.userId === actor.userId;

  return (
    <>
      <SignedInBar name={session.name} roleLabel={ROLE_LABELS[session.role]} />
      <PageShell title={record.displayName}>
        <p className="mt-2">
          <Link className="text-[#3E5849] underline" href="/admin/practitioners">
            All practitioners
          </Link>
        </p>
        <p className="mt-4 text-lg">
          Status: <strong>{PRACTITIONER_STATUS_LABELS[record.status]}</strong> · Identity{" "}
          {record.identityVerifiedAt ? "verified" : "not verified"} · Account{" "}
          {record.accountStatus.toLowerCase()}
        </p>

        <section className="mt-10" aria-labelledby="status">
          <h2 id="status" className="text-2xl font-semibold">
            Status
          </h2>
          {self ? (
            <p className="mt-2">This is your own record. Another administrator must verify it.</p>
          ) : record.allowedTransitions.length === 0 ? null : (
            <>
              {record.allowedTransitions.includes("VERIFIED") &&
              record.verifyBlockers.length > 0 ? (
                <div className="mt-3 rounded-lg bg-[#FFF3D6] px-4 py-3 text-[#7A5200]">
                  <p className="font-semibold">Before this practitioner can be verified:</p>
                  <ul className="mt-1 list-disc pl-6">
                    {record.verifyBlockers.map((b) => (
                      <li key={b}>{VERIFY_BLOCKERS[b]}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {record.allowedTransitions.map((to) => (
                <Form
                  key={to}
                  action={changeStatusAction}
                  submitLabel={`Move to ${PRACTITIONER_STATUS_LABELS[to].toLowerCase()}`}
                  secondary={to === "SUSPENDED"}
                >
                  <Hidden name="practitionerId" value={record.id} />
                  <Hidden name="status" value={to} />
                  {to === "VERIFIED" ? (
                    <Field
                      name="totpCode"
                      label="Your 6-digit code"
                      autoComplete="one-time-code"
                      inputMode="numeric"
                      helper="Verifying a practitioner needs a fresh code from your authenticator app."
                    />
                  ) : null}
                </Form>
              ))}
            </>
          )}
        </section>

        <section className="mt-12" aria-labelledby="profile">
          <h2 id="profile" className="text-2xl font-semibold">
            Profile
          </h2>
          <p className="mt-2 text-[#596459]">
            Display consent:{" "}
            {record.displayConsentAt ? `given ${formatIst(record.displayConsentAt)}` : "not given"}
          </p>
          <Form action={updateProfileAction} submitLabel="Save profile">
            <Hidden name="practitionerId" value={record.id} />
            <Field
              name="displayName"
              label="Name shown to customers"
              defaultValue={record.displayName}
            />
            <TextArea
              name="bio"
              label="Short bio"
              defaultValue={record.bio ?? undefined}
              maxLength={1000}
              required={false}
              helper="Plain text. No claims of cures or outcomes."
            />
            <Checkbox
              name="displayConsent"
              label="The practitioner agreed that their name and verified credentials may be shown to customers"
              defaultChecked={record.displayConsentAt !== null}
            />
          </Form>
          <h3 className="mt-8 text-xl font-semibold">Photo</h3>
          {record.hasPhoto ? (
            <p className="mt-2">
              <a
                className="text-[#3E5849] underline"
                href={`/api/files/photo/${record.id}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                View current photo
              </a>
            </p>
          ) : (
            <p className="mt-2">No photo yet.</p>
          )}
          <Form action={uploadPhotoAction} submitLabel="Upload photo" secondary>
            <Hidden name="practitionerId" value={record.id} />
            <FileField
              name="file"
              label="Photo"
              accept="image/jpeg,image/png"
              helper="JPG or PNG, up to 5 MB. Only with the practitioner's consent."
            />
          </Form>
        </section>

        <section className="mt-12" aria-labelledby="credentials">
          <h2 id="credentials" className="text-2xl font-semibold">
            Credentials
          </h2>
          <p className="mt-2 max-w-prose">
            Only an administrator marks a credential verified. Changing a credential&rsquo;s
            details, such as a renewed validity date, clears its verification.
          </p>
          <ul className="mt-4 flex flex-col gap-6">
            {record.credentials.map((c) => (
              <li key={c.id} className="rounded-xl border border-[#DDD3C3] bg-[#FFFDF9] p-5">
                <CredentialSummary c={c} />
                <DocumentLinks c={c} />
                {!c.verifiedAt && !self && c.expiry !== "EXPIRED" ? (
                  <Form action={verifyCredentialAction} submitLabel="Mark as verified">
                    <Hidden name="credentialId" value={c.id} />
                  </Form>
                ) : null}
                <details className="mt-3">
                  <summary className="min-h-11 cursor-pointer text-[#3E5849] underline">
                    Edit or renew
                  </summary>
                  <Form action={updateCredentialAction} submitLabel="Save credential" secondary>
                    <Hidden name="credentialId" value={c.id} />
                    <CredentialFields c={c} />
                  </Form>
                </details>
                <details className="mt-1">
                  <summary className="min-h-11 cursor-pointer text-[#3E5849] underline">
                    Upload a document
                  </summary>
                  <Form action={uploadDocumentAction} submitLabel="Upload" secondary>
                    <Hidden name="credentialId" value={c.id} />
                    <FileField
                      name="file"
                      label="Document"
                      accept="application/pdf,image/jpeg,image/png"
                      helper="PDF, JPG or PNG, up to 5 MB."
                    />
                  </Form>
                </details>
              </li>
            ))}
          </ul>
          <details className="mt-6">
            <summary className="min-h-11 cursor-pointer text-lg font-semibold text-[#3E5849] underline">
              Add a credential
            </summary>
            <Form action={addCredentialAction} submitLabel="Add credential">
              <Hidden name="practitionerId" value={record.id} />
              <CredentialFields />
            </Form>
          </details>
        </section>

        <section className="mt-12" aria-labelledby="services">
          <h2 id="services" className="text-2xl font-semibold">
            Approved services
          </h2>
          {record.approvals.length === 0 ? (
            <p className="mt-2">Not approved for any service yet.</p>
          ) : null}
          <ul className="mt-4 flex flex-col gap-4">
            {record.approvals.map((a) => (
              <li key={a.id} className="rounded-xl border border-[#DDD3C3] bg-[#FFFDF9] p-5">
                <p className="text-lg font-semibold">{a.serviceName}</p>
                <p className="text-[#596459]">
                  Approved {formatIst(a.approvedAt)}
                  {a.revokedAt ? ` · Revoked ${formatIst(a.revokedAt)}` : ""}
                </p>
                {a.scopeNotes ? (
                  <p className="mt-1 whitespace-pre-line">Scope: {a.scopeNotes}</p>
                ) : null}
                {!a.revokedAt && !self ? (
                  <Form action={revokeApprovalAction} submitLabel="Revoke approval" secondary>
                    <Hidden name="approvalId" value={a.id} />
                  </Form>
                ) : null}
              </li>
            ))}
          </ul>
          {!self && services.length > 0 ? (
            <Form action={approveServiceAction} submitLabel="Approve for service">
              <Hidden name="practitionerId" value={record.id} />
              <Select
                name="serviceId"
                label="Service"
                options={services.map((s) => ({
                  value: s.id,
                  label: `${s.name}${s.isActive ? "" : " (inactive)"}`,
                }))}
              />
              <TextArea
                name="scopeNotes"
                label="Scope notes"
                maxLength={500}
                required={false}
                helper="What they may provide within their verified qualifications and lawful scope."
              />
            </Form>
          ) : null}
        </section>

        <section className="mt-12" aria-labelledby="area">
          <h2 id="area" className="text-2xl font-semibold">
            Service area
          </h2>
          {record.pinCodes.length === 0 ? <p className="mt-2">No pin codes yet.</p> : null}
          <ul className="mt-4 flex flex-wrap gap-3">
            {record.pinCodes.map((p) => (
              <li
                key={p.pinCode}
                className="rounded-lg border border-[#DDD3C3] bg-[#FFFDF9] px-4 py-2"
              >
                {p.pinCode} · {p.locality}
                {p.isActive ? "" : " (coverage deactivated)"}
                <Form action={removePinAction} submitLabel="Remove" secondary>
                  <Hidden name="practitionerId" value={record.id} />
                  <Hidden name="pinCode" value={p.pinCode} />
                </Form>
              </li>
            ))}
          </ul>
          <Form action={addPinsAction} submitLabel="Add pin codes">
            <Hidden name="practitionerId" value={record.id} />
            <TextArea
              name="pinCodes"
              label="Pin codes"
              helper="Separate with commas or spaces. Each must already be an active coverage area."
            />
          </Form>
        </section>

        <section className="mt-12" aria-labelledby="availability">
          <h2 id="availability" className="text-2xl font-semibold">
            Availability
          </h2>
          <AvailabilityEditor availability={record.availability} />
        </section>
      </PageShell>
    </>
  );
}
