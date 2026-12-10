import "server-only";

import type { Actor } from "@/server/authz/actor";
import { db } from "@/server/db";
import type { CoverageCheckDTO } from "@/server/dto/catalog";
import { parseInput } from "@/server/errors";
import { pinCode } from "@/lib/validation/common";

/** Anyone. Only active coverage areas count. */
export async function checkCoverage(_actor: Actor, pin: unknown): Promise<CoverageCheckDTO> {
  const code = parseInput(pinCode, pin);
  const area = await db.coverageArea.findFirst({
    where: { pinCode: code, isActive: true },
    select: { locality: true },
  });
  return { covered: area !== null, locality: area?.locality ?? null };
}
