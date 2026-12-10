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

export async function writeAudit(tx: Tx, actor: Actor, entry: AuditEntry): Promise<void> {
  await tx.auditLog.create({
    data: {
      actorUserId: actorUserIdOf(actor),
      actorRole: actorRoleOf(actor),
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetId ?? null,
      metadata: (entry.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
      ipHash: entry.ipHash ?? null,
      requestId: entry.requestId ?? null,
    },
  });
}
