import Link from "next/link";
import { Suspense } from "react";

import { Field, Form, Hidden } from "@/components/forms/Form";
import { Loading, PageShell } from "@/components/PageShell";
import { ROLE_LABELS, SignedInBar } from "@/components/SignedInBar";
import { requireRoleOr404 } from "@/server/auth/session";
import { COVERAGE_PAGE_SIZE, searchCoverage } from "@/server/repositories/coverage";

import { addAreaAction, setAreaActiveAction } from "./actions";
import { CoverageImport } from "./CoverageImport";

export default function CoveragePage(props: PageProps<"/admin/coverage">) {
  return (
    <Suspense fallback={<Loading />}>
      <Coverage searchParams={props.searchParams} />
    </Suspense>
  );
}

function one(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

async function Coverage({
  searchParams,
}: {
  searchParams: PageProps<"/admin/coverage">["searchParams"];
}) {
  // ADMIN only: a REPRESENTATIVE gets the same 404 as anyone else.
  const { session, actor } = await requireRoleOr404(["ADMIN"]);
  const sp = await searchParams;
  const q = one(sp.q) ?? "";
  const status = one(sp.status) ?? "all";
  const page = one(sp.page) ?? "1";
  let result;
  try {
    result = await searchCoverage(actor, { q, status, page });
  } catch {
    result = await searchCoverage(actor, {});
  }
  const pages = Math.max(1, Math.ceil(result.total / COVERAGE_PAGE_SIZE));
  const link = (p: number) =>
    `/admin/coverage?${new URLSearchParams({ q, status, page: String(p) }).toString()}`;

  return (
    <>
      <SignedInBar name={session.name} roleLabel={ROLE_LABELS[session.role]} />
      <PageShell title="Coverage areas">
        <p className="mt-4 max-w-prose">
          Requests are accepted only from active pin codes on this list. A pin code that is not
          here, or is deactivated, gets the polite &ldquo;we do not cover this area yet&rdquo;
          message.
        </p>

        <section className="mt-10" aria-labelledby="import-heading">
          <h2 id="import-heading" className="text-2xl font-semibold">
            Import from a CSV file
          </h2>
          <p className="mt-2 max-w-prose">
            You see a preview first. Nothing is saved until you confirm, and nothing is saved if
            any row has a problem. Imported pin codes become active.
          </p>
          <CoverageImport />
        </section>

        <section className="mt-12" aria-labelledby="add-heading">
          <h2 id="add-heading" className="text-2xl font-semibold">
            Add one pin code
          </h2>
          <Form action={addAreaAction} submitLabel="Add pin code">
            <Field
              name="pinCode"
              label="Pin code"
              inputMode="numeric"
              autoComplete="off"
              helper="6 digits, not starting with 0."
            />
            <Field name="locality" label="Locality" autoComplete="off" />
            <Field name="district" label="City or district" autoComplete="off" />
          </Form>
        </section>

        <section className="mt-12" aria-labelledby="list-heading">
          <h2 id="list-heading" className="text-2xl font-semibold">
            Pin codes ({result.total})
          </h2>
          <form method="get" action="/admin/coverage" role="search" className="mt-4 flex flex-wrap items-end gap-4">
            <div className="flex flex-col gap-1">
              <label htmlFor="q" className="font-semibold">
                Search
              </label>
              <input
                id="q"
                name="q"
                defaultValue={q}
                maxLength={80}
                className="min-h-11 rounded-lg border border-[#76806F] bg-[#FFFDF9] px-3 py-2"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="status" className="font-semibold">
                Show
              </label>
              <select
                id="status"
                name="status"
                defaultValue={status}
                className="min-h-11 rounded-lg border border-[#76806F] bg-[#FFFDF9] px-3 py-2"
              >
                <option value="all">All</option>
                <option value="active">Active</option>
                <option value="inactive">Deactivated</option>
              </select>
            </div>
            <button
              type="submit"
              className="min-h-11 rounded-lg border border-[#A85A3C] bg-[#FFFDF9] px-5 py-2 font-semibold text-[#8F4A30]"
            >
              Search
            </button>
          </form>

          {result.items.length === 0 ? (
            <p className="mt-6">No pin codes found.</p>
          ) : (
            <ul className="mt-6 flex flex-col gap-4">
              {result.items.map((a) => (
                <li key={a.id} className="rounded-xl border border-[#DDD3C3] bg-[#FFFDF9] p-4">
                  <p className="text-lg font-semibold">
                    {a.pinCode} · {a.locality}
                  </p>
                  <p className="text-[#596459]">
                    {a.district} · {a.isActive ? "Active" : "Deactivated"} · {a.practitionerCount}{" "}
                    {a.practitionerCount === 1 ? "practitioner" : "practitioners"}
                  </p>
                  <Form
                    action={setAreaActiveAction}
                    submitLabel={a.isActive ? "Deactivate" : "Reactivate"}
                    secondary
                  >
                    <Hidden name="id" value={a.id} />
                    <Hidden name="active" value={a.isActive ? "false" : "true"} />
                  </Form>
                </li>
              ))}
            </ul>
          )}
          {pages > 1 ? (
            <nav aria-label="Pages" className="mt-6 flex gap-6">
              {result.page > 1 ? (
                <Link className="text-[#3E5849] underline" href={link(result.page - 1)}>
                  Previous page
                </Link>
              ) : null}
              <span>
                Page {result.page} of {pages}
              </span>
              {result.page < pages ? (
                <Link className="text-[#3E5849] underline" href={link(result.page + 1)}>
                  Next page
                </Link>
              ) : null}
            </nav>
          ) : null}
        </section>
      </PageShell>
    </>
  );
}
