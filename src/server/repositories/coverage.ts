/**
 * Coverage areas (pin codes SOMATRIX visits). ADMIN manages the list; anyone
 * may ask whether one pin code is covered. No pin codes are seeded: the list
 * comes only from an ADMIN (CSV import or one at a time).
 */
import "server-only";

import { z } from "zod";

import { plainText } from "@/lib/validation/text";

import { env } from "@/lib/env";
import { pinCode } from "@/lib/validation/common";
import type { Actor } from "@/server/authz/actor";
import { authorize, SYSTEM } from "@/server/authz/can";
import {
  type CoverageRow,
  parseCoverageCsv,
  type RowError,
  validateCoverageEntry,
} from "@/server/coverage/csvImport";
import { db, type Tx } from "@/server/db";
import type { CoverageCheckDTO } from "@/server/dto/catalog";
import { OutOfCoverageError, parseInput, ValidationError } from "@/server/errors";

import { writeAudit } from "./audit";

/**
 * Anyone. Whether the pin code is in active coverage, and the locality name
 * only. Throws ValidationError for a malformed pin code.
 */
export async function checkCoverage(pin: unknown): Promise<CoverageCheckDTO> {
  const code = parseInput(pinCode, pin);
  const area = await db.coverageArea.findFirst({
    where: { pinCode: code, isActive: true },
    select: { locality: true },
  });
  return { covered: area !== null, locality: area?.locality ?? null };
}

/**
 * COVERAGE_MODE decides what happens to a request outside coverage. The only
 * mode is "block" (the default): the request is refused. Used inside the
 * booking transaction.
 */
export async function assertCovered(tx: Pick<Tx, "coverageArea">, code: string): Promise<void> {
  const area = await tx.coverageArea.findFirst({
    where: { pinCode: code, isActive: true },
    select: { id: true },
  });
  if (!area && env.COVERAGE_MODE === "block") throw new OutOfCoverageError();
}

// ------------------------------------------------------------------ ADMIN: list and search

export interface CoverageAreaDTO {
  id: string;
  pinCode: string;
  locality: string;
  district: string;
  isActive: boolean;
  practitionerCount: number;
}

export const searchSchema = z.strictObject({
  q: plainText(80).default(""),
  status: z.enum(["all", "active", "inactive"]).default("all"),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});

export const COVERAGE_PAGE_SIZE = 50;

/** ADMIN only. Search by pin code prefix, locality or district. */
export async function searchCoverage(
  actor: Actor,
  input: unknown,
): Promise<{ items: CoverageAreaDTO[]; total: number; page: number }> {
  authorize(actor, "coverage.manage", SYSTEM);
  const { q, status, page } = parseInput(searchSchema, input ?? {});
  const where = {
    ...(status === "all" ? {} : { isActive: status === "active" }),
    ...(q
      ? /^\d+$/.test(q)
        ? { pinCode: { startsWith: q } }
        : {
            OR: [
              { locality: { contains: q, mode: "insensitive" as const } },
              { district: { contains: q, mode: "insensitive" as const } },
            ],
          }
      : {}),
  };
  const [rows, total] = await Promise.all([
    db.coverageArea.findMany({
      where,
      orderBy: { pinCode: "asc" },
      skip: (page - 1) * COVERAGE_PAGE_SIZE,
      take: COVERAGE_PAGE_SIZE,
      include: { _count: { select: { practitioners: true } } },
    }),
    db.coverageArea.count({ where }),
  ]);
  return {
    total,
    page,
    items: rows.map((r) => ({
      id: r.id,
      pinCode: r.pinCode,
      locality: r.locality,
      district: r.district,
      isActive: r.isActive,
      practitionerCount: r._count.practitioners,
    })),
  };
}

// ------------------------------------------------------------------ ADMIN: one at a time

function fieldError(path: string, message: string): ValidationError {
  return new ValidationError(
    new z.ZodError([{ code: "custom", path: [path], message, input: undefined }]),
  );
}

export const addSchema = z.strictObject({
  pinCode: z.string().max(12),
  locality: z.string().max(200),
  district: z.string().max(200),
});

/** ADMIN only. Adds a pin code, or reactivates and renames an existing one. */
export async function addCoverageArea(actor: Actor, input: unknown): Promise<CoverageAreaDTO> {
  authorize(actor, "coverage.manage", SYSTEM);
  const raw = parseInput(addSchema, input);
  const { entry, problems } = validateCoverageEntry(raw.pinCode, raw.locality, raw.district);
  if (!entry) throw fieldError("pinCode", problems.join(" "));
  const row = await db.$transaction(async (tx) => {
    const saved = await tx.coverageArea.upsert({
      where: { pinCode: entry.pinCode },
      create: { pinCode: entry.pinCode, locality: entry.locality, district: entry.district },
      update: { locality: entry.locality, district: entry.district, isActive: true },
      include: { _count: { select: { practitioners: true } } },
    });
    await writeAudit(tx, actor, {
      action: "coverage.add",
      targetType: "CoverageArea",
      targetId: saved.id,
      metadata: { pinCode: saved.pinCode },
    });
    return saved;
  });
  return {
    id: row.id,
    pinCode: row.pinCode,
    locality: row.locality,
    district: row.district,
    isActive: row.isActive,
    practitionerCount: row._count.practitioners,
  };
}

export const setActiveSchema = z.strictObject({
  id: z.uuid(),
  active: z.enum(["true", "false"]).transform((v) => v === "true"),
});

/**
 * ADMIN only. A deactivated pin code stops being accepted for new requests
 * at once. Practitioner service areas keep the pin code so reactivating
 * restores them.
 */
export async function setCoverageAreaActive(actor: Actor, input: unknown): Promise<void> {
  authorize(actor, "coverage.manage", SYSTEM);
  const { id, active } = parseInput(setActiveSchema, input);
  await db.$transaction(async (tx) => {
    const area = await tx.coverageArea.update({ where: { id }, data: { isActive: active } });
    await writeAudit(tx, actor, {
      action: active ? "coverage.activate" : "coverage.deactivate",
      targetType: "CoverageArea",
      targetId: id,
      metadata: { pinCode: area.pinCode },
    });
  });
}

// ------------------------------------------------------------------ ADMIN: CSV import

export type ImportAction = "NEW" | "UPDATE" | "REACTIVATE" | "UNCHANGED";

export interface CoverageImportPreviewDTO {
  rows: (Omit<CoverageRow, "neutralised"> & { action: ImportAction; neutralised: boolean })[];
  errors: RowError[];
  counts: Record<ImportAction, number>;
  /** False when any row has an error: nothing can be saved until the file is fixed. */
  canImport: boolean;
}

export const csvSchema = z.string().max(300_000);

async function planImport(csv: string): Promise<CoverageImportPreviewDTO> {
  const parsed = parseCoverageCsv(csv);
  const existing = new Map(
    (
      await db.coverageArea.findMany({
        where: { pinCode: { in: parsed.rows.map((r) => r.pinCode) } },
        select: { pinCode: true, locality: true, district: true, isActive: true },
      })
    ).map((r) => [r.pinCode, r]),
  );
  const counts: Record<ImportAction, number> = { NEW: 0, UPDATE: 0, REACTIVATE: 0, UNCHANGED: 0 };
  const rows = parsed.rows.map((r) => {
    const cur = existing.get(r.pinCode);
    const action: ImportAction = !cur
      ? "NEW"
      : !cur.isActive
        ? "REACTIVATE"
        : cur.locality !== r.locality || cur.district !== r.district
          ? "UPDATE"
          : "UNCHANGED";
    counts[action] += 1;
    return { ...r, action };
  });
  return {
    rows,
    errors: parsed.errors,
    counts,
    canImport: parsed.errors.length === 0 && rows.length > 0,
  };
}

/** ADMIN only. Validates the file and shows what an import would do. Saves nothing. */
export async function previewCoverageImport(
  actor: Actor,
  csv: unknown,
): Promise<CoverageImportPreviewDTO> {
  authorize(actor, "coverage.manage", SYSTEM);
  return planImport(parseInput(csvSchema, csv));
}

/**
 * ADMIN only. Re-validates the whole file on the server (the preview the
 * browser saw is never trusted) and saves it in one transaction, or saves
 * nothing if any row has an error. Imported pin codes become active.
 */
export async function importCoverageCsv(
  actor: Actor,
  csv: unknown,
): Promise<{ counts: Record<ImportAction, number> }> {
  authorize(actor, "coverage.manage", SYSTEM);
  const plan = await planImport(parseInput(csvSchema, csv));
  if (!plan.canImport) {
    throw fieldError("csv", "The file has problems. Fix them and preview it again.");
  }
  await db.$transaction(async (tx) => {
    const fresh = plan.rows.filter((r) => r.action === "NEW");
    if (fresh.length > 0) {
      await tx.coverageArea.createMany({
        data: fresh.map((r) => ({
          pinCode: r.pinCode,
          locality: r.locality,
          district: r.district,
        })),
        skipDuplicates: true,
      });
    }
    for (const r of plan.rows) {
      if (r.action === "UPDATE" || r.action === "REACTIVATE") {
        await tx.coverageArea.update({
          where: { pinCode: r.pinCode },
          data: { locality: r.locality, district: r.district, isActive: true },
        });
      }
    }
    await writeAudit(tx, actor, {
      action: "coverage.import",
      targetType: "CoverageArea",
      metadata: {
        new: plan.counts.NEW,
        updated: plan.counts.UPDATE,
        reactivated: plan.counts.REACTIVATE,
        unchanged: plan.counts.UNCHANGED,
      },
    });
  });
  return { counts: plan.counts };
}

/** For pickers (practitioner service area). ADMIN only. Active pin codes. */
export async function listActiveCoverageForAdmin(
  actor: Actor,
): Promise<{ pinCode: string; locality: string }[]> {
  authorize(actor, "coverage.manage", SYSTEM);
  return db.coverageArea.findMany({
    where: { isActive: true },
    orderBy: { pinCode: "asc" },
    select: { pinCode: true, locality: true },
    take: 5000,
  });
}
