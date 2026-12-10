import Link from "next/link";
import { Suspense } from "react";

import { Field, Form, Hidden } from "@/components/forms/Form";
import { Loading, PageShell } from "@/components/PageShell";
import { ROLE_LABELS, SignedInBar } from "@/components/SignedInBar";
import { CREDENTIAL_TYPE_LABELS, EXPIRY_LABELS } from "@/components/staff/CredentialList";
import { requireRoleOr404 } from "@/server/auth/session";
import { PRACTITIONER_STATUS_LABELS } from "@/server/practitioners/status";
import {
  listCredentialAlerts,
  listPractitionersForAdmin,
} from "@/server/repositories/practitioners";

import { createRecordAction } from "./actions";

export default function PractitionersPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Practitioners />
    </Suspense>
  );
}

async function Practitioners() {
  const { session, actor } = await requireRoleOr404(["ADMIN"]);
  const [{ practitioners, withoutRecord }, alerts] = await Promise.all([
    listPractitionersForAdmin(actor),
    listCredentialAlerts(actor),
  ]);
  return (
    <>
      <SignedInBar name={session.name} roleLabel={ROLE_LABELS[session.role]} />
      <PageShell title="Practitioners">
        <p className="mt-4 max-w-prose">
          Only verified practitioners can be assigned to visits. To add someone new,{" "}
          <Link className="text-[#3E5849] underline" href="/admin/users">
            invite them as a practitioner
          </Link>
          , then start their record here.
        </p>

        {alerts.length > 0 ? (
          <section
            className="mt-8 rounded-xl border border-[#7A5200] bg-[#FFF3D6] p-5"
            aria-labelledby="alerts"
          >
            <h2 id="alerts" className="text-2xl font-semibold text-[#7A5200]">
              Credentials to renew
            </h2>
            <p className="mt-2">
              An expired required credential stops the practitioner being assigned until it is
              renewed and verified again.
            </p>
            <ul className="mt-4 flex flex-col gap-2">
              {alerts.map((a) => (
                <li key={a.credentialId}>
                  <Link
                    className="font-semibold text-[#3E5849] underline"
                    href={`/admin/practitioners/${a.practitionerId}`}
                  >
                    {a.practitionerName}
                  </Link>
                  : {CREDENTIAL_TYPE_LABELS[a.type]} &ldquo;{a.title}&rdquo;, valid until{" "}
                  {a.expiresAt} (<strong>{EXPIRY_LABELS[a.expiry]}</strong>
                  {a.isRequired ? ", required" : ""})
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {withoutRecord.length > 0 ? (
          <section className="mt-10" aria-labelledby="new">
            <h2 id="new" className="text-2xl font-semibold">
              Practitioner accounts without a record
            </h2>
            <ul className="mt-4 flex flex-col gap-4">
              {withoutRecord.map((u) => (
                <li key={u.userId} className="rounded-xl border border-[#DDD3C3] bg-[#FFFDF9] p-5">
                  <p className="text-lg font-semibold">{u.name}</p>
                  <p className="text-[#596459]">
                    {u.email} · Account{" "}
                    {u.accountStatus === "INVITED" ? "invited" : u.accountStatus.toLowerCase()}
                  </p>
                  <Form action={createRecordAction} submitLabel="Start record" secondary>
                    <Hidden name="userId" value={u.userId} />
                    <Field
                      name="displayName"
                      label="Name shown to customers"
                      defaultValue={u.name}
                      helper="As it appears on their verified identity document."
                    />
                  </Form>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section className="mt-10" aria-labelledby="list">
          <h2 id="list" className="text-2xl font-semibold">
            Records
          </h2>
          {practitioners.length === 0 ? (
            <p className="mt-4">No practitioner records yet.</p>
          ) : (
            <ul className="mt-4 flex flex-col gap-4">
              {practitioners.map((p) => (
                <li key={p.id} className="rounded-xl border border-[#DDD3C3] bg-[#FFFDF9] p-5">
                  <Link
                    className="text-lg font-semibold text-[#3E5849] underline"
                    href={`/admin/practitioners/${p.id}`}
                  >
                    {p.displayName}
                  </Link>
                  <p className="text-[#596459]">
                    {PRACTITIONER_STATUS_LABELS[p.status]} · Identity{" "}
                    {p.identityVerified ? "verified" : "not verified"} · {p.pinCount} pin{" "}
                    {p.pinCount === 1 ? "code" : "codes"}
                    {p.accountStatus !== "ACTIVE"
                      ? ` · Account ${p.accountStatus.toLowerCase()}`
                      : ""}
                  </p>
                  <p>
                    {p.services.length > 0
                      ? `Approved for: ${p.services.join(", ")}`
                      : "Not approved for any service yet"}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </PageShell>
    </>
  );
}
