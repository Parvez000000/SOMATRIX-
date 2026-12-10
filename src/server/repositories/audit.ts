/**
 * Audit log writer. Metadata must hold codes and ids only, never personal
 * data (no names, mobile numbers, addresses or health text).
 */
import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { type Actor, actorRoleOf, actorUserIdOf } from "@/server/authz/actor";
import type { Tx } from "@/server/db";

export interface AuditEntry {
  action: string;
  targetType: string;
  targetId?: string | null;
  metadata?: Record<string, string | number | boolean | null>;
  ipHash?: string | null;
  requestId?: string | null;
}

/** Scheduled jobs write audit entries as SYSTEM (no user). */
export const SYSTEM_AUDIT_ACTOR = "SYSTEM" as const;

export async function writeAudit(
  tx: Pick<Tx, "auditLog">,
  actor: Actor | typeof SYSTEM_AUDIT_ACTOR,
  entry: AuditEntry,
): Promise<void> {
  const system = actor === SYSTEM_AUDIT_ACTOR;
  await tx.auditLog.create({
    data: {
      actorUserId: system ? null : actorUserIdOf(actor),
      actorRole: system ? "SYSTEM" : actorRoleOf(actor),
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetId ?? null,
      metadata: (entry.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
      ipHash: entry.ipHash ?? null,
      requestId: entry.requestId ?? null,
    },
  });
}
