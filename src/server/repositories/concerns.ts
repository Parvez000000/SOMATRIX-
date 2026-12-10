import "server-only";

import type { Actor } from "@/server/authz/actor";
import { db } from "@/server/db";
import type { PublicConcernDTO } from "@/server/dto/catalog";

import { publicServiceWhere } from "./services";

/** Anyone. A concern is a reason for an assessment, never a promise of treatment. */
export async function listPublicConcerns(_actor: Actor): Promise<PublicConcernDTO[]> {
  const rows = await db.concern.findMany({
    where: { isActive: true },
    orderBy: [{ sortOrder: "asc" }, { label: "asc" }],
    include: { defaultService: { select: { slug: true, id: true } } },
  });
  const publicIds = new Set(
    (await db.service.findMany({ where: publicServiceWhere, select: { id: true } })).map(
      (s) => s.id,
    ),
  );
  return rows.map((c) => ({
    id: c.id,
    slug: c.slug,
    label: c.label,
    defaultServiceSlug:
      c.defaultService && publicIds.has(c.defaultService.id) ? c.defaultService.slug : null,
  }));
}
