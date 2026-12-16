/**
 * Counts for the admin overview page (/admin). Numbers only: no names,
 * contact details or health-related text, so nothing here is audit-logged.
 * Each count uses the same filter as the page it links to.
 */
import "server-only";

import { type Actor, requireRole } from "@/server/authz/actor";
import { authorize, SYSTEM } from "@/server/authz/can";
import { db } from "@/server/db";
import { OPEN_STATUSES } from "@/server/repositories/bookingOps";
import { ISSUE_TASK_TYPES } from "@/server/repositories/staffTasks";

export interface AdminOverviewDTO {
  newRequests: number;
  openRequests: number;
  openChangeRequests: number;
  openIssues: number;
  pendingCharges: number;
  newMessages: number;
  openDataRequests: number;
}

/** ADMIN only. */
export async function getAdminOverview(actor: Actor): Promise<AdminOverviewDTO> {
  requireRole(actor, ["ADMIN"]);
  authorize(actor, "charge.read", SYSTEM);
  authorize(actor, "contactMessage.read", SYSTEM);
  authorize(actor, "dataRequest.manage", SYSTEM);
  const [
    newRequests,
    openRequests,
    openChangeRequests,
    openIssues,
    pendingCharges,
    newMessages,
    openDataRequests,
  ] = await Promise.all([
    db.booking.count({ where: { status: "REQUEST_RECEIVED" } }),
    db.booking.count({ where: { status: { in: [...OPEN_STATUSES] } } }),
    db.changeRequest.count({ where: { status: "OPEN" } }),
    db.staffTask.count({ where: { status: "OPEN", type: { in: [...ISSUE_TASK_TYPES] } } }),
    db.customerCharge.count({ where: { status: "PENDING" } }),
    db.contactMessage.count({ where: { status: "NEW" } }),
    db.dataRequest.count({ where: { status: { in: ["OPEN", "IN_PROGRESS"] } } }),
  ]);
  return {
    newRequests,
    openRequests,
    openChangeRequests,
    openIssues,
    pendingCharges,
    newMessages,
    openDataRequests,
  };
}
