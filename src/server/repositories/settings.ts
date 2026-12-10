import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import type { Actor } from "@/server/authz/actor";
import { authorize, SYSTEM } from "@/server/authz/can";
import { db } from "@/server/db";
import { NotFoundError, parseInput } from "@/server/errors";
import {
  isSettingKey,
  resolveSettings,
  SETTING_KEYS,
  SETTING_SCHEMAS,
  type Settings,
} from "@/server/settings/definitions";

import { writeAudit } from "./audit";

/** Internal: settings used by server logic (charges, visibility window). Not a DTO for clients. */
export async function loadSettings(): Promise<Settings> {
  const rows = await db.setting.findMany({ where: { key: { in: SETTING_KEYS } } });
  return resolveSettings(rows);
}

/** ADMIN only. */
export async function getSettingsForAdmin(actor: Actor): Promise<Settings> {
  authorize(actor, "settings.manage", SYSTEM);
  return loadSettings();
}

/** ADMIN only. Validates the value with the key's schema. */
export async function updateSetting(actor: Actor, key: string, value: unknown): Promise<Settings> {
  authorize(actor, "settings.manage", SYSTEM);
  if (!isSettingKey(key)) throw new NotFoundError();
  const parsed = parseInput(SETTING_SCHEMAS[key], value) as Prisma.InputJsonValue;
  await db.$transaction(async (tx) => {
    await tx.setting.upsert({
      where: { key },
      create: { key, value: parsed, updatedByUserId: actor.userId },
      update: { value: parsed, updatedByUserId: actor.userId },
    });
    await writeAudit(tx, actor, {
      action: "setting.update",
      targetType: "Setting",
      targetId: key,
      // Setting values are numbers/codes, never personal data.
      metadata: { value: parsed as string | number },
    });
  });
  return loadSettings();
}

/** Charge rules shown to the public (amounts and from which status they apply). */
export interface PublicChargeRulesDTO {
  cancellationChargePaise: number;
  rescheduleChargePaise: number;
  chargeFromStatus: Settings["chargeFromStatus"];
}

/** Anyone. Only the charge rules, which must be shown before a customer submits a request. */
export async function getPublicChargeRules(_actor: Actor): Promise<PublicChargeRulesDTO> {
  const s = await loadSettings();
  return {
    cancellationChargePaise: s.cancellationChargePaise,
    rescheduleChargePaise: s.rescheduleChargePaise,
    chargeFromStatus: s.chargeFromStatus,
  };
}
