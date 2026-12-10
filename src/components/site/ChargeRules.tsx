import { connection } from "next/server";
import { Suspense } from "react";

import { STATUS_LABELS } from "@/lib/bookingStatus";
import { formatRupees } from "@/lib/utils/money";
import { GUEST } from "@/server/authz/actor";
import { getPublicChargeRules, type PublicChargeRulesDTO } from "@/server/repositories/settings";

/**
 * The cancellation and rescheduling charges, read from settings (never
 * hard-coded). The rules are NEEDS CONFIRMATION by the founders.
 */
export function ChargeRules({ children }: { children: (rules: ChargeText) => React.ReactNode }) {
  return (
    <Suspense fallback={<p className="text-muted">Loading the current charges…</p>}>
      <Loaded>{children}</Loaded>
    </Suspense>
  );
}

export interface ChargeText {
  cancel: string;
  reschedule: string;
  fromStatus: string;
  raw: PublicChargeRulesDTO;
}

async function Loaded({ children }: { children: (rules: ChargeText) => React.ReactNode }) {
  await connection();
  const raw = await getPublicChargeRules(GUEST);
  return children({
    cancel: formatRupees(raw.cancellationChargePaise),
    reschedule: formatRupees(raw.rescheduleChargePaise),
    fromStatus: STATUS_LABELS[raw.chargeFromStatus],
    raw,
  });
}

/** The standard wording of the charge rules, used on several pages. */
export function ChargeRulesList() {
  return (
    <ChargeRules>
      {(c) => (
        <ul className="space-y-3">
          <li>
            <strong>Cancelling:</strong> {c.cancel}, only if you cancel after your visit is{" "}
            <em>{c.fromStatus}</em>.
          </li>
          <li>
            <strong>Rescheduling:</strong> {c.reschedule}, only if you ask to change the time after
            your visit is <em>{c.fromStatus}</em>.
          </li>
          <li>
            No charge if you cancel or reschedule before then, and never when SOMATRIX cancels or
            reschedules.
          </li>
          <li>
            You can ask to cancel or reschedule; a member of our team then makes the change. The
            charge depends on the status of your booking at the moment you ask.
          </li>
          <li>Any charge is collected by hand (there is no online payment).</li>
          <li className="text-muted">
            NEEDS CONFIRMATION: these charge rules are awaiting final confirmation by the SOMATRIX
            founders.
          </li>
        </ul>
      )}
    </ChargeRules>
  );
}
