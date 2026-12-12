import "server-only";

import { z } from "zod";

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
  type SettingKey,
  type Settings,
} from "@/server/settings/definitions";
import type { RequestContext } from "@/server/requestContext";

import { writeAudit } from "./audit";
import { assertFreshTotp } from "./mfa";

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
  const parsed = parseInput(SETTING_SCHEMAS[key], value) as Prisma.InputJsonValue | null;
  await db.$transaction(async (tx) => {
    if (parsed === null) {
      await tx.setting.deleteMany({ where: { key } });
    } else {
      await tx.setting.upsert({
        where: { key },
        create: { key, value: parsed, updatedByUserId: actor.userId },
        update: { value: parsed, updatedByUserId: actor.userId },
      });
    }
    await writeAudit(tx, actor, {
      action: "setting.update",
      targetType: "Setting",
      targetId: key,
      // Setting values are numbers/codes, never personal data.
      metadata: { value: parsed as string | number | null },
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

/**
 * ADMIN only, with a fresh 2FA code (Part 7). Saves every setting in one
 * transaction. Each key is validated with its own schema; unknown keys are
 * rejected. Only keys whose value changed are written and audit-logged.
 */
export async function updateSettings(
  actor: Actor,
  input: unknown,
  ctx: RequestContext,
  now: Date = new Date(),
): Promise<Settings> {
  authorize(actor, "settings.manage", SYSTEM);
  const { totpCode, ...values } = parseInput(
    z.strictObject({ ...SETTINGS_SHAPE, totpCode: z.string().max(20) }),
    input,
  );
  await assertFreshTotp(actor, totpCode, ctx, now);
  const current = await loadSettings();
  await db.$transaction(async (tx) => {
    for (const key of SETTING_KEYS) {
      const value = values[key] as Prisma.InputJsonValue | null;
      if (JSON.stringify(value) === JSON.stringify(current[key])) continue;
      if (value === null) {
        // Unset (for example retentionDaysSensitive): no row means the default, null.
        await tx.setting.deleteMany({ where: { key } });
      } else {
        await tx.setting.upsert({
          where: { key },
          create: { key, value, updatedByUserId: actor.userId },
          update: { value, updatedByUserId: actor.userId },
        });
      }
      await writeAudit(tx, actor, {
        action: "setting.update",
        targetType: "Setting",
        targetId: key,
        // Setting values are numbers, codes and keyword lists, never personal data.
        metadata: {
          value: Array.isArray(value) ? value.join(", ") : (value as string | number | null),
        },
        requestId: ctx.requestId,
        ipHash: ctx.ipHash,
      });
    }
  });
  return loadSettings();
}

const SETTINGS_SHAPE = SETTING_SCHEMAS as { [K in SettingKey]: (typeof SETTING_SCHEMAS)[K] };
