import Link from "next/link";
import { telHref } from "@/lib/security/safeUrl";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { Loading } from "@/components/PageShell";
import { ActionForm } from "@/components/staff/ActionForm";
import { StaffFrame } from "@/components/staff/StaffFrame";
import { formatIst } from "@/lib/utils/time";
import { getRequestContext } from "@/server/auth/context";
import { requireRoleOr404 } from "@/server/auth/session";
import { getContactMessage } from "@/server/repositories/adminData";

import { markContactHandledAction } from "../../actions";

export default function MessagePage(props: PageProps<"/admin/messages/[id]">) {
  return (
    <Suspense fallback={<Loading />}>
      <Message params={props.params} />
    </Suspense>
  );
}

async function Message({ params }: { params: PageProps<"/admin/messages/[id]">["params"] }) {
  const { session, actor } = await requireRoleOr404(["ADMIN"]);
  const { id } = await params;
  const m = await getContactMessage(actor, id, await getRequestContext());
  if (!m) notFound();
  return (
    <StaffFrame session={session} title={`Message from ${m.name}`}>
      <p className="mt-2">
        <Link className="text-sage-700 underline" href="/admin/messages">
          All messages
        </Link>
      </p>
      <dl className="mt-6 flex flex-col gap-2">
        <div>
          <dt className="font-semibold">Received</dt>
          <dd>{formatIst(m.createdAt)}</dd>
        </div>
        {m.mobileE164 ? (
          <div>
            <dt className="font-semibold">Mobile</dt>
            <dd>
              <a className="text-sage-700 underline" href={telHref(m.mobileE164)}>
                {m.mobileE164}
              </a>
            </dd>
          </div>
        ) : null}
        {m.email ? (
          <div>
            <dt className="font-semibold">Email</dt>
            <dd>{m.email}</dd>
          </div>
        ) : null}
        <div>
          <dt className="font-semibold">Message</dt>
          <dd className="max-w-prose whitespace-pre-line rounded-md border border-line bg-paper p-4">
            {m.message}
          </dd>
        </div>
      </dl>
      {m.status === "NEW" ? (
        <ActionForm
          action={markContactHandledAction}
          submitLabel="Mark as handled"
          hidden={{ messageId: m.id }}
        />
      ) : (
        <p className="mt-6 text-muted">Handled {m.handledAt ? formatIst(m.handledAt) : ""}.</p>
      )}
    </StaffFrame>
  );
}
