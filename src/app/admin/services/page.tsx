import { Suspense } from "react";

import { Field, TextArea } from "@/components/forms/Form";
import { Select } from "@/components/forms/Select";
import { Loading } from "@/components/PageShell";
import { ActionForm } from "@/components/staff/ActionForm";
import { Flag, StaffFrame } from "@/components/staff/StaffFrame";
import { formatRupees } from "@/lib/utils/money";
import { requireRoleOr404 } from "@/server/auth/session";
import type { AdminServiceDTO } from "@/server/dto/catalog";
import { listServicesForAdmin } from "@/server/repositories/services";

import { saveServiceAction, setServiceActiveAction } from "../actions";

export default function ServicesPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Services />
    </Suspense>
  );
}

const RULES = [
  { value: "ALWAYS", label: "Always listed when published" },
  {
    value: "NEEDS_APPROVED_PRACTITIONER",
    label: "Listed only when a verified practitioner is approved for it",
  },
];

const rupees = (p: number | null) => (p === null ? "" : String(p / 100));

function ServiceFields({ s }: { s?: AdminServiceDTO }) {
  return (
    <>
      <Field name="name" label="Name" defaultValue={s?.name} autoComplete="off" />
      <Field
        name="slug"
        label="Short web name (slug)"
        defaultValue={s?.slug}
        autoComplete="off"
        helper="Lowercase letters, digits and hyphens."
      />
      <TextArea
        name="description"
        label="Description"
        defaultValue={s?.description}
        maxLength={1000}
        helper="Plain and honest. Never promise an outcome."
      />
      <Select
        name="visibilityRule"
        label="When it is listed"
        options={RULES}
        defaultValue={s?.visibilityRule ?? "NEEDS_APPROVED_PRACTITIONER"}
      />
      <Field
        name="defaultDurationMinutes"
        label="Usual visit length (minutes)"
        inputMode="numeric"
        defaultValue={String(s?.defaultDurationMinutes ?? 60)}
      />
      <Field
        name="feeGuidanceMin"
        label="Fee guidance from (rupees)"
        inputMode="numeric"
        required={false}
        defaultValue={rupees(s?.feeGuidanceMinPaise ?? null)}
      />
      <Field
        name="feeGuidanceMax"
        label="Fee guidance up to (rupees)"
        inputMode="numeric"
        required={false}
        defaultValue={rupees(s?.feeGuidanceMaxPaise ?? null)}
        helper="Representatives see this range when they quote. Travel is included."
      />
      <Field
        name="sortOrder"
        label="Order in lists"
        inputMode="numeric"
        required={false}
        defaultValue={String(s?.sortOrder ?? 0)}
      />
    </>
  );
}

async function Services() {
  const { session, actor } = await requireRoleOr404(["ADMIN"]);
  const services = await listServicesForAdmin(actor);
  return (
    <StaffFrame
      session={session}
      title="Services"
      intro="A service is what a practitioner provides. Services outside our scope are refused by the server: they cannot be created, published or booked."
    >
      <ul className="mt-6 flex flex-col gap-4">
        {services.map((s) => (
          <li key={s.id} className="rounded-lg border border-line bg-paper p-5">
            <p className="text-lg font-semibold">
              {s.name}{" "}
              {s.isPubliclyListed ? (
                <Flag tone="info">Listed publicly</Flag>
              ) : (
                <Flag>Not listed</Flag>
              )}
            </p>
            <p className="text-muted">
              {s.isActive ? "Published" : "Unpublished"} ·{" "}
              {RULES.find((r) => r.value === s.visibilityRule)?.label} ·{" "}
              {s.feeGuidanceMinPaise !== null || s.feeGuidanceMaxPaise !== null
                ? `Fee guidance ${s.feeGuidanceMinPaise !== null ? formatRupees(s.feeGuidanceMinPaise) : "?"} to ${s.feeGuidanceMaxPaise !== null ? formatRupees(s.feeGuidanceMaxPaise) : "?"}`
                : "No fee guidance"}
            </p>
            <ActionForm
              action={setServiceActiveAction}
              submitLabel={s.isActive ? "Unpublish" : "Publish"}
              secondary
              hidden={{ serviceId: s.id, active: s.isActive ? "false" : "true" }}
              confirm={
                s.isActive ? "Customers will no longer be able to choose this service." : undefined
              }
            />
            <details className="mt-3">
              <summary className="min-h-11 cursor-pointer text-sage-700 underline">Edit</summary>
              <ActionForm
                action={saveServiceAction}
                submitLabel="Save service"
                hidden={{ serviceId: s.id }}
              >
                <ServiceFields s={s} />
              </ActionForm>
            </details>
          </li>
        ))}
      </ul>
      <section aria-labelledby="new" className="mt-10 rounded-lg border border-line bg-sand p-5">
        <h2 id="new" className="text-2xl font-semibold">
          Add a service
        </h2>
        <ActionForm action={saveServiceAction} submitLabel="Create service">
          <ServiceFields />
        </ActionForm>
      </section>
    </StaffFrame>
  );
}
