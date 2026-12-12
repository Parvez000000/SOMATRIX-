import { Suspense } from "react";

import { Field, Form, Hidden } from "@/components/forms/Form";
import { Select } from "@/components/forms/Select";
import { Loading, PageShell } from "@/components/PageShell";
import { ROLE_LABELS, SignedInBar } from "@/components/SignedInBar";
import { requireRoleOr404 } from "@/server/auth/session";
import { can } from "@/server/authz/can";
import { listStaffForAdmin } from "@/server/repositories/staff";
import { formatIst } from "@/lib/utils/time";

import { changeRoleAction, inviteStaffAction, setActiveAction } from "./actions";

const STAFF_ROLE_OPTIONS = [
  { value: "PRACTITIONER", label: "Practitioner" },
  { value: "REPRESENTATIVE", label: "Representative" },
  { value: "ADMIN", label: "Administrator" },
] as const;

const STATUS_LABEL = { INVITED: "Invited", ACTIVE: "Active", SUSPENDED: "Deactivated" } as const;

export default function UsersPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Users />
    </Suspense>
  );
}

async function Users() {
  // ADMIN only: a REPRESENTATIVE gets the same 404 as anyone else.
  const { session, actor } = await requireRoleOr404(["ADMIN"]);
  const users = await listStaffForAdmin(actor);
  return (
    <>
      <SignedInBar name={session.name} roleLabel={ROLE_LABELS[session.role]} />
      <PageShell title="Staff accounts">
        <section className="mt-8" aria-labelledby="invite">
          <h2 id="invite" className="text-2xl font-semibold">
            Invite a staff member
          </h2>
          <p className="mt-2 max-w-prose">
            They get an email with a link to set their password. Administrators and representatives
            must set up two-step verification before they can do anything.
          </p>
          <Form action={inviteStaffAction} submitLabel="Send invitation">
            <Field name="name" label="Full name" autoComplete="off" />
            <Field name="email" label="Email address" type="email" autoComplete="off" />
            <Select name="role" label="Role" options={STAFF_ROLE_OPTIONS} />
            <Field
              name="totpCode"
              label="Your 6-digit code"
              helper="From your authenticator app. Inviting staff needs a fresh code."
              autoComplete="one-time-code"
              inputMode="numeric"
            />
          </Form>
        </section>

        <section className="mt-12" aria-labelledby="list">
          <h2 id="list" className="text-2xl font-semibold">
            Staff
          </h2>
          <p className="mt-2 max-w-prose">
            Changing a role or deactivating someone needs a fresh code from your authenticator app
            and signs them out everywhere. The last active administrator cannot be changed.
          </p>
          <ul className="mt-6 flex flex-col gap-6">
            {users.map((u) => {
              const self = u.id === actor.userId;
              return (
                <li key={u.id} className="rounded-xl border border-[#DDD3C3] bg-[#FFFDF9] p-5">
                  <p className="text-lg font-semibold">{u.name}</p>
                  <p>{u.email}</p>
                  <p className="text-[#596459]">
                    {ROLE_LABELS[u.role]} · {STATUS_LABEL[u.status]} · Two-step verification{" "}
                    {u.twoFactorEnabled ? "on" : "off"}
                    {u.lastLoginAt ? ` · Last sign-in ${formatIst(u.lastLoginAt)}` : ""}
                  </p>
                  {self ? (
                    <p className="mt-2 text-[#596459]">
                      This is you. Another administrator must change your account.
                    </p>
                  ) : (
                    <details className="mt-3">
                      <summary className="min-h-11 cursor-pointer text-[#3E5849] underline">
                        Change role or access
                      </summary>
                      {can(actor, "user.changeRole", { type: "user", userId: u.id }) &&
                      u.status !== "INVITED" ? (
                        <Form action={changeRoleAction} submitLabel="Change role" secondary>
                          <Hidden name="userId" value={u.id} />
                          <Select
                            name="role"
                            label="New role"
                            options={STAFF_ROLE_OPTIONS}
                            defaultValue={u.role}
                          />
                          <Field
                            name="totpCode"
                            label="Your 6-digit code"
                            autoComplete="one-time-code"
                            inputMode="numeric"
                          />
                        </Form>
                      ) : null}
                      {can(actor, "user.deactivate", { type: "user", userId: u.id }) ? (
                        <Form
                          action={setActiveAction}
                          submitLabel={u.status === "SUSPENDED" ? "Reactivate" : "Deactivate"}
                          secondary
                        >
                          <Hidden name="userId" value={u.id} />
                          <Hidden
                            name="active"
                            value={u.status === "SUSPENDED" ? "true" : "false"}
                          />
                          <Field
                            name="totpCode"
                            label="Your 6-digit code"
                            autoComplete="one-time-code"
                            inputMode="numeric"
                          />
                        </Form>
                      ) : null}
                    </details>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      </PageShell>
    </>
  );
}
