import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { Checkbox, FileField, Form, TextArea } from "@/components/forms/Form";
import { Loading, PageShell } from "@/components/PageShell";
import { ROLE_LABELS, SignedInBar } from "@/components/SignedInBar";
import { AvailabilityEditor } from "@/components/staff/AvailabilityEditor";
import { CredentialSummary, DocumentLinks } from "@/components/staff/CredentialList";
import { requireRoleOrLogin } from "@/server/auth/session";
import { PRACTITIONER_STATUS_LABELS } from "@/server/practitioners/status";
import { getOwnPractitionerRecord } from "@/server/repositories/practitioners";

import { updateOwnProfileAction, uploadOwnPhotoAction } from "./actions";

export const metadata: Metadata = { title: "Your profile", robots: { index: false } };

export default function OwnProfilePage() {
  return (
    <Suspense fallback={<Loading />}>
      <Profile />
    </Suspense>
  );
}

async function Profile() {
  const { session, actor } = await requireRoleOrLogin(["PRACTITIONER"]);
  const record = await getOwnPractitionerRecord(actor);
  return (
    <>
      <SignedInBar name={session.name} roleLabel={ROLE_LABELS[session.role]} />
      <PageShell title="Your profile">
        <p className="mt-2">
          <Link className="text-[#3E5849] underline" href="/practitioner">
            Back to your visits
          </Link>
        </p>
        {!record ? (
          <p className="mt-6 max-w-prose">
            The SOMATRIX team has not set up your practitioner record yet. They will contact you to
            check your credentials.
          </p>
        ) : (
          <>
            <p className="mt-4 text-lg">
              {record.displayName} · <strong>{PRACTITIONER_STATUS_LABELS[record.status]}</strong>
            </p>
            <p className="mt-2 max-w-prose text-[#596459]">
              Your name and credentials are changed by the SOMATRIX team after they check your
              documents. You can change your bio, photo and availability here.
            </p>

            <section className="mt-10" aria-labelledby="about">
              <h2 id="about" className="text-2xl font-semibold">
                About you
              </h2>
              <Form action={updateOwnProfileAction} submitLabel="Save">
                <TextArea
                  name="bio"
                  label="Short bio"
                  defaultValue={record.bio ?? undefined}
                  maxLength={1000}
                  required={false}
                  helper="Plain text. Describe your experience. Please do not promise cures or outcomes."
                />
                <Checkbox
                  name="displayConsent"
                  label="I agree that my name and verified credentials may be shown to customers whose visit I am assigned to"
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
                    View your photo
                  </a>
                </p>
              ) : null}
              <Form action={uploadOwnPhotoAction} submitLabel="Upload photo" secondary>
                <FileField
                  name="file"
                  label="Photo"
                  accept="image/jpeg,image/png"
                  helper="JPG or PNG, up to 5 MB."
                />
              </Form>
            </section>

            <section className="mt-12" aria-labelledby="creds">
              <h2 id="creds" className="text-2xl font-semibold">
                Your credentials
              </h2>
              {record.credentials.length === 0 ? <p className="mt-2">None recorded yet.</p> : null}
              <ul className="mt-4 flex flex-col gap-4">
                {record.credentials.map((c) => (
                  <li key={c.id} className="rounded-xl border border-[#DDD3C3] bg-[#FFFDF9] p-5">
                    <CredentialSummary c={c} />
                    <DocumentLinks c={c} />
                  </li>
                ))}
              </ul>
            </section>

            <section className="mt-12" aria-labelledby="services">
              <h2 id="services" className="text-2xl font-semibold">
                Services and area
              </h2>
              <p className="mt-2">
                {record.approvals
                  .filter((a) => !a.revokedAt)
                  .map((a) => a.serviceName)
                  .join(", ") || "Not approved for any service yet."}
              </p>
              <p className="mt-2 text-[#596459]">
                Pin codes: {record.pinCodes.map((p) => p.pinCode).join(", ") || "none yet"}
              </p>
            </section>

            <section className="mt-12" aria-labelledby="availability">
              <h2 id="availability" className="text-2xl font-semibold">
                Your availability
              </h2>
              <AvailabilityEditor availability={record.availability} />
            </section>
          </>
        )}
      </PageShell>
    </>
  );
}
