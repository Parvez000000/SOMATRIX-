import Link from "next/link";
import { Suspense } from "react";

import { Loading } from "@/components/PageShell";
import { StaffFrame } from "@/components/staff/StaffFrame";
import { formatIst } from "@/lib/utils/time";
import { requireRoleOr404 } from "@/server/auth/session";
import { listContactMessages } from "@/server/repositories/adminData";

export default function MessagesPage(props: PageProps<"/admin/messages">) {
  return (
    <Suspense fallback={<Loading />}>
      <Messages searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Messages({
  searchParams,
}: {
  searchParams: PageProps<"/admin/messages">["searchParams"];
}) {
  const { session, actor } = await requireRoleOr404(["ADMIN"]);
  const sp = await searchParams;
  const status = sp.status === "HANDLED" ? "HANDLED" : "NEW";
  const rows = await listContactMessages(actor, status);
  return (
    <StaffFrame
      session={session}
      title="Contact messages"
      intro="Messages from the contact page. Opening one shows the sender's contact details and is recorded in the audit log."
    >
      <p className="mt-4 flex gap-6">
        <Link
          className="text-sage-700 underline"
          href="/admin/messages"
          aria-current={status === "NEW" ? "page" : undefined}
        >
          New
        </Link>
        <Link
          className="text-sage-700 underline"
          href="/admin/messages?status=HANDLED"
          aria-current={status === "HANDLED" ? "page" : undefined}
        >
          Handled
        </Link>
      </p>
      {rows.length === 0 ? <p className="mt-6">No messages.</p> : null}
      <ul className="mt-6 flex flex-col gap-3">
        {rows.map((m) => (
          <li key={m.id} className="rounded-lg border border-line bg-paper p-4">
            <Link
              className="font-semibold text-sage-700 underline"
              href={`/admin/messages/${m.id}`}
            >
              {m.name}
            </Link>
            <p className="text-muted">
              {formatIst(m.createdAt)} ·{" "}
              {[m.hasMobile ? "mobile" : null, m.hasEmail ? "email" : null]
                .filter(Boolean)
                .join(" and ")}{" "}
              given
            </p>
          </li>
        ))}
      </ul>
    </StaffFrame>
  );
}
