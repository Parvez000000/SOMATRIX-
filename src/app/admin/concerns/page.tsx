import { Suspense } from "react";

import { Field } from "@/components/forms/Form";
import { Select } from "@/components/forms/Select";
import { Loading } from "@/components/PageShell";
import { ActionForm } from "@/components/staff/ActionForm";
import { StaffFrame } from "@/components/staff/StaffFrame";
import { requireRoleOr404 } from "@/server/auth/session";
import { type AdminConcernDTO, listConcernsForAdmin } from "@/server/repositories/adminData";
import { listServicesForAdmin } from "@/server/repositories/services";

import { saveConcernAction } from "../actions";

export default function ConcernsPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Concerns />
    </Suspense>
  );
}

function ConcernFields({
  c,
  services,
}: {
  c?: AdminConcernDTO;
  services: { id: string; name: string }[];
}) {
  return (
    <>
      <Field
        name="label"
        label="Concern as customers see it"
        defaultValue={c?.label}
        autoComplete="off"
      />
      <Field name="slug" label="Short web name (slug)" defaultValue={c?.slug} autoComplete="off" />
      <Select
        name="defaultServiceId"
        label="Usual service"
        options={[
          { value: "", label: "None" },
          ...services.map((s) => ({ value: s.id, label: s.name })),
        ]}
        defaultValue={c?.defaultServiceId ?? ""}
      />
      <Select
        name="isActive"
        label="Shown on the request form"
        options={[
          { value: "true", label: "Yes" },
          { value: "false", label: "No" },
        ]}
        defaultValue={c ? String(c.isActive) : "true"}
      />
      <Field
        name="sortOrder"
        label="Order in lists"
        inputMode="numeric"
        required={false}
        defaultValue={String(c?.sortOrder ?? 0)}
      />
    </>
  );
}

async function Concerns() {
  const { session, actor } = await requireRoleOr404(["ADMIN"]);
  const [concerns, services] = await Promise.all([
    listConcernsForAdmin(actor),
    listServicesForAdmin(actor),
  ]);
  const options = services.map((s) => ({ id: s.id, name: s.name }));
  return (
    <StaffFrame
      session={session}
      title="Concerns"
      intro="A concern is why a customer is asking. It is a reason for an assessment, never a promise of treatment."
    >
      <ul className="mt-6 flex flex-col gap-4">
        {concerns.map((c) => (
          <li key={c.id} className="rounded-lg border border-line bg-paper p-5">
            <p className="text-lg font-semibold">{c.label}</p>
            <p className="text-muted">
              {c.isActive ? "Shown" : "Hidden"} · Usual service: {c.defaultServiceName ?? "none"}
            </p>
            <details className="mt-2">
              <summary className="min-h-11 cursor-pointer text-sage-700 underline">Edit</summary>
              <ActionForm
                action={saveConcernAction}
                submitLabel="Save concern"
                hidden={{ concernId: c.id }}
              >
                <ConcernFields c={c} services={options} />
              </ActionForm>
            </details>
          </li>
        ))}
      </ul>
      <section aria-labelledby="new" className="mt-10 rounded-lg border border-line bg-sand p-5">
        <h2 id="new" className="text-2xl font-semibold">
          Add a concern
        </h2>
        <ActionForm action={saveConcernAction} submitLabel="Create concern">
          <ConcernFields services={options} />
        </ActionForm>
      </section>
    </StaffFrame>
  );
}
