/**
 * Practitioner records (Part 5): profile, credentials, service approvals,
 * service area and status. Availability lives in ./availability.ts and
 * eligibility for a booking in ./eligibility.ts.
 *
 * Who may do what (src/server/authz/can.ts):
 *  - ADMIN manages everything here. Verifying credentials, approving
 *    services and changing status use `practitioner.verify` (never on
 *    oneself); marking VERIFIED also needs a fresh two-step code.
 *  - A PRACTITIONER reads only their own record and changes only their bio,
 *    photo and display consent (and availability, in ./availability.ts).
 *    Asking for anyone else's record answers "not found".
 *  - REPRESENTATIVE: see ./availability.ts.
 * Every change is audit-logged with codes and ids only.
 */
import "server-only";

import { z } from "zod";

import { sanitizeText } from "@/lib/validation/text";

import type { Prisma } from "@/generated/prisma/client";
import type { PractitionerStatus } from "@/generated/prisma/enums";
import { addDays, dateOnlyToDb, dbDateToString, istDateString } from "@/lib/utils/time";
import type { Actor } from "@/server/authz/actor";
import { authorize, authorizeOr404, SYSTEM } from "@/server/authz/can";
import { db, type Tx } from "@/server/db";
import type {
  CredentialAlertDTO,
  CredentialDTO,
  PractitionerListItemDTO,
  PractitionerRecordDTO,
} from "@/server/dto/practitioner";
import { NotFoundError, parseInput, ValidationError } from "@/server/errors";
import {
  allowedPractitionerTransitions,
  canTransitionPractitioner,
  EXPIRY_WARNING_DAYS,
  expiryState,
  VERIFY_BLOCKERS,
  verificationBlockers,
} from "@/server/practitioners/status";
import type { RequestContext } from "@/server/requestContext";
import { assertServiceAllowed } from "@/server/services/serviceGuard";
import { type OpenedObject, openObject, storeUpload } from "@/server/storage";

import { writeAudit } from "./audit";
import { toAvailabilityDTO } from "./availability";
import { assertFreshTotp } from "./mfa";

/** Bumped when the wording of the display consent changes. */
export const PRACTITIONER_DISPLAY_CONSENT_VERSION = "2026-12-draft";

const MAX_DOCUMENTS_PER_CREDENTIAL = 5;

export function fieldError(path: string, message: string): ValidationError {
  return new ValidationError(
    new z.ZodError([{ code: "custom", path: [path], message, input: undefined }]),
  );
}

/** Plain text, sanitised (see src/lib/validation/text.ts), length-limited. */
const plainText = (max: number, multiline = false) =>
  z
    .string()
    .max(max * 4, { error: `Please keep this under ${max} characters.` })
    .transform((v) => sanitizeText(v, { multiline }))
    .pipe(z.string().max(max, { error: `Please keep this under ${max} characters.` }));

const requiredPlain = (max: number, label: string) =>
  plainText(max).pipe(z.string().min(1, { error: `${label} is required.` }));

const optionalPlain = (max: number, multiline = false) =>
  plainText(max, multiline)
    .optional()
    .transform((v) => (v ? v : null));

const checkbox = z
  .enum(["yes"])
  .optional()
  .transform((v) => v === "yes");

const optionalDate = z
  .union([z.literal(""), z.iso.date({ error: "Use a valid date." })])
  .optional()
  .transform((v) => (v ? v : null));

// ------------------------------------------------------------------ loading

const recordInclude = {
  user: { select: { status: true } },
  credentials: { orderBy: [{ type: "asc" }, { createdAt: "asc" }] },
  serviceApprovals: {
    orderBy: { approvedAt: "desc" },
    include: { service: { select: { name: true } } },
  },
  coverage: {
    orderBy: { pinCode: "asc" },
    include: { area: { select: { locality: true, isActive: true } } },
  },
  availabilityRules: { orderBy: [{ weekday: "asc" }, { startMinute: "asc" }] },
  availabilityExceptions: { orderBy: { date: "asc" } },
} satisfies Prisma.PractitionerProfileInclude;

type RecordRow = Prisma.PractitionerProfileGetPayload<{ include: typeof recordInclude }>;

async function verifierNames(ids: (string | null)[]): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter((v): v is string => v !== null))];
  if (wanted.length === 0) return new Map();
  const users = await db.user.findMany({
    where: { id: { in: wanted } },
    select: { id: true, name: true },
  });
  return new Map(users.map((u) => [u.id, u.name]));
}

function credentialDTO(
  c: RecordRow["credentials"][number],
  names: Map<string, string>,
  now: Date,
): CredentialDTO {
  const today = istDateString(now);
  const expiresAt = c.expiresAt ? dbDateToString(c.expiresAt) : null;
  return {
    id: c.id,
    type: c.type,
    title: c.title,
    issuer: c.issuer,
    number: c.number,
    issuedAt: c.issuedAt ? dbDateToString(c.issuedAt) : null,
    expiresAt,
    expiry: expiryState(expiresAt, today, addDays(today, EXPIRY_WARNING_DAYS)),
    isRequired: c.isRequired,
    verifiedAt: c.verifiedAt,
    verifiedByName: c.verifiedByUserId ? (names.get(c.verifiedByUserId) ?? null) : null,
    showToCustomers: c.showToCustomers,
    documentCount: c.documentKeys.length,
  };
}

function blockersFor(row: RecordRow, now: Date) {
  return verificationBlockers({
    identityVerifiedAt: row.identityVerifiedAt,
    today: istDateString(now),
    credentials: row.credentials.map((c) => ({
      type: c.type,
      isRequired: c.isRequired,
      verifiedAt: c.verifiedAt,
      expiresAt: c.expiresAt ? dbDateToString(c.expiresAt) : null,
    })),
  });
}

async function toRecordDTO(
  row: RecordRow,
  forAdmin: boolean,
  now: Date,
): Promise<PractitionerRecordDTO> {
  const names = await verifierNames(row.credentials.map((c) => c.verifiedByUserId));
  return {
    id: row.id,
    userId: row.userId,
    displayName: row.displayName,
    bio: row.bio,
    hasPhoto: row.photoKey !== null,
    displayConsentAt: row.displayConsentAt,
    status: row.status,
    accountStatus: row.user.status,
    identityVerifiedAt: row.identityVerifiedAt,
    credentials: row.credentials.map((c) => credentialDTO(c, names, now)),
    approvals: row.serviceApprovals.map((a) => ({
      id: a.id,
      serviceId: a.serviceId,
      serviceName: a.service.name,
      scopeNotes: a.scopeNotes,
      approvedAt: a.approvedAt,
      revokedAt: a.revokedAt,
    })),
    pinCodes: row.coverage.map((c) => ({
      pinCode: c.pinCode,
      locality: c.area.locality,
      isActive: c.area.isActive,
    })),
    availability: toAvailabilityDTO(row),
    allowedTransitions: forAdmin ? [...allowedPractitionerTransitions(row.status)] : [],
    verifyBlockers: forAdmin ? blockersFor(row, now) : [],
  };
}

/** The profile's owner, for policy checks. NotFoundError when missing. */
export async function practitionerOwner(
  client: Pick<Tx, "practitionerProfile">,
  practitionerId: unknown,
): Promise<{ id: string; userId: string }> {
  const id = z.uuid().safeParse(practitionerId);
  if (!id.success) throw new NotFoundError();
  const row = await client.practitionerProfile.findUnique({
    where: { id: id.data },
    select: { id: true, userId: true },
  });
  if (!row) throw new NotFoundError();
  return row;
}

/** ADMIN, or the practitioner themselves. Anyone else gets NotFoundError. */
export async function getPractitionerRecord(
  actor: Actor,
  practitionerId: unknown,
  now: Date = new Date(),
): Promise<PractitionerRecordDTO> {
  const owner = await practitionerOwner(db, practitionerId);
  authorizeOr404(actor, "practitioner.readRecord", { type: "practitioner", userId: owner.userId });
  const row = await db.practitionerProfile.findUniqueOrThrow({
    where: { id: owner.id },
    include: recordInclude,
  });
  return toRecordDTO(row, actor.role === "ADMIN", now);
}

/** PRACTITIONER: their own record, or null if an ADMIN has not created it yet. */
export async function getOwnPractitionerRecord(
  actor: Actor,
  now: Date = new Date(),
): Promise<PractitionerRecordDTO | null> {
  if (actor.kind !== "user" || actor.role !== "PRACTITIONER") throw new NotFoundError();
  const row = await db.practitionerProfile.findUnique({
    where: { userId: actor.userId },
    include: recordInclude,
  });
  if (!row) return null;
  authorizeOr404(actor, "practitioner.readRecord", { type: "practitioner", userId: row.userId });
  return toRecordDTO(row, false, now);
}

/** REPRESENTATIVE and ADMIN. Every practitioner record, plus practitioner accounts that have none yet. */
export async function listPractitionersForAdmin(
  actor: Actor,
  now: Date = new Date(),
): Promise<{
  practitioners: PractitionerListItemDTO[];
  withoutRecord: { userId: string; name: string; email: string; accountStatus: string }[];
}> {
  authorize(actor, "practitioner.list", SYSTEM);
  const today = istDateString(now);
  const warnBy = dateOnlyToDb(addDays(today, EXPIRY_WARNING_DAYS));
  const [rows, accounts] = await Promise.all([
    db.practitionerProfile.findMany({
      orderBy: { displayName: "asc" },
      take: 1000,
      include: {
        user: { select: { status: true } },
        serviceApprovals: {
          where: { revokedAt: null },
          include: { service: { select: { name: true } } },
        },
        _count: {
          select: {
            coverage: true,
            credentials: { where: { expiresAt: { lte: warnBy } } },
          },
        },
      },
    }),
    db.user.findMany({
      where: { role: "PRACTITIONER", practitionerProfile: null },
      orderBy: { name: "asc" },
      select: { id: true, name: true, email: true, status: true },
      take: 500,
    }),
  ]);
  return {
    practitioners: rows.map((r) => ({
      id: r.id,
      displayName: r.displayName,
      status: r.status,
      accountStatus: r.user.status,
      identityVerified: r.identityVerifiedAt !== null,
      services: r.serviceApprovals.map((a) => a.service.name),
      pinCount: r._count.coverage,
      credentialAlerts: r._count.credentials,
    })),
    withoutRecord: accounts.map((a) => ({
      userId: a.id,
      name: a.name,
      email: a.email,
      accountStatus: a.status,
    })),
  };
}

// ------------------------------------------------------------------ profile

export const createSchema = z.strictObject({
  userId: z.uuid(),
  displayName: requiredPlain(80, "Display name"),
});

/**
 * ADMIN only. Starts the record for an invited (or active) PRACTITIONER
 * account. Status starts at APPLIED.
 */
export async function createPractitionerProfile(
  actor: Actor,
  input: unknown,
  ctx?: RequestContext,
): Promise<{ id: string }> {
  const data = parseInput(createSchema, input);
  authorize(actor, "practitioner.manage", { type: "practitioner", userId: data.userId });
  return db.$transaction(async (tx) => {
    const user = await tx.user.findUnique({
      where: { id: data.userId },
      select: { role: true, practitionerProfile: { select: { id: true } } },
    });
    if (!user || user.role !== "PRACTITIONER") throw new NotFoundError();
    if (user.practitionerProfile)
      throw fieldError("userId", "This practitioner already has a record.");
    const profile = await tx.practitionerProfile.create({
      data: { userId: data.userId, displayName: data.displayName },
      select: { id: true },
    });
    await writeAudit(tx, actor, {
      action: "practitioner.create",
      targetType: "PractitionerProfile",
      targetId: profile.id,
      ...ctx,
    });
    return profile;
  });
}

export const adminProfileSchema = z.strictObject({
  practitionerId: z.uuid(),
  displayName: requiredPlain(80, "Display name"),
  bio: optionalPlain(1000, true),
  displayConsent: checkbox,
});

async function recordDisplayConsent(
  tx: Tx,
  actor: Actor,
  userId: string,
  give: boolean,
  now: Date,
): Promise<void> {
  if (give) {
    await tx.consentRecord.create({
      data: {
        userId,
        type: "PRACTITIONER_DISPLAY",
        policyVersion: PRACTITIONER_DISPLAY_CONSENT_VERSION,
        source: "FORM",
        recordedByUserId: actor.kind === "user" ? actor.userId : null,
        acceptedAt: now,
      },
    });
  } else {
    await tx.consentRecord.updateMany({
      where: { userId, type: "PRACTITIONER_DISPLAY", withdrawnAt: null },
      data: { withdrawnAt: now },
    });
  }
}

/** ADMIN only. Display name, bio and the practitioner's display consent. */
export async function updatePractitionerProfile(
  actor: Actor,
  input: unknown,
  ctx?: RequestContext,
  now: Date = new Date(),
): Promise<void> {
  const data = parseInput(adminProfileSchema, input);
  const owner = await practitionerOwner(db, data.practitionerId);
  authorize(actor, "practitioner.manage", { type: "practitioner", userId: owner.userId });
  await db.$transaction(async (tx) => {
    const cur = await tx.practitionerProfile.findUniqueOrThrow({
      where: { id: owner.id },
      select: { displayConsentAt: true },
    });
    const consentChanged = data.displayConsent !== (cur.displayConsentAt !== null);
    await tx.practitionerProfile.update({
      where: { id: owner.id },
      data: {
        displayName: data.displayName,
        bio: data.bio,
        ...(consentChanged ? { displayConsentAt: data.displayConsent ? now : null } : {}),
      },
    });
    if (consentChanged)
      await recordDisplayConsent(tx, actor, owner.userId, data.displayConsent, now);
    await writeAudit(tx, actor, {
      action: "practitioner.profile_update",
      targetType: "PractitionerProfile",
      targetId: owner.id,
      metadata: consentChanged ? { displayConsent: data.displayConsent } : undefined,
      ...ctx,
    });
  });
}

export const ownProfileSchema = z.strictObject({
  bio: optionalPlain(1000, true),
  displayConsent: checkbox,
});

/**
 * PRACTITIONER, own record only: bio and display consent. The display name
 * is shown to customers as verified, so only an ADMIN changes it.
 */
export async function updateOwnPractitionerProfile(
  actor: Actor,
  input: unknown,
  ctx?: RequestContext,
  now: Date = new Date(),
): Promise<void> {
  if (actor.kind !== "user" || actor.role !== "PRACTITIONER") throw new NotFoundError();
  const data = parseInput(ownProfileSchema, input);
  await db.$transaction(async (tx) => {
    const row = await tx.practitionerProfile.findUnique({
      where: { userId: actor.userId },
      select: { id: true, userId: true, displayConsentAt: true },
    });
    if (!row) throw new NotFoundError();
    authorize(actor, "practitioner.editProfile", { type: "practitioner", userId: row.userId });
    const consentChanged = data.displayConsent !== (row.displayConsentAt !== null);
    await tx.practitionerProfile.update({
      where: { id: row.id },
      data: {
        bio: data.bio,
        ...(consentChanged ? { displayConsentAt: data.displayConsent ? now : null } : {}),
      },
    });
    if (consentChanged) await recordDisplayConsent(tx, actor, row.userId, data.displayConsent, now);
    await writeAudit(tx, actor, {
      action: "practitioner.profile_update",
      targetType: "PractitionerProfile",
      targetId: row.id,
      metadata: consentChanged ? { displayConsent: data.displayConsent } : undefined,
      ...ctx,
    });
  });
}

/** ADMIN, or the practitioner themselves. JPG or PNG, at most 5 MB, checked by content. */
export async function uploadPractitionerPhoto(
  actor: Actor,
  practitionerId: unknown,
  file: unknown,
  ctx?: RequestContext,
): Promise<void> {
  const owner = await practitionerOwner(db, practitionerId);
  authorizeOr404(actor, "practitioner.editProfile", { type: "practitioner", userId: owner.userId });
  const { key } = await storeUpload(file, ["jpg", "png"], "photo");
  await db.$transaction(async (tx) => {
    await tx.practitionerProfile.update({ where: { id: owner.id }, data: { photoKey: key } });
    await writeAudit(tx, actor, {
      action: "practitioner.photo_upload",
      targetType: "PractitionerProfile",
      targetId: owner.id,
      ...ctx,
    });
  });
}

/** ADMIN, or the practitioner themselves. Logged. */
export async function openPractitionerPhoto(
  actor: Actor,
  practitionerId: unknown,
  ctx?: RequestContext,
): Promise<OpenedObject> {
  const owner = await practitionerOwner(db, practitionerId);
  authorizeOr404(actor, "practitioner.readRecord", { type: "practitioner", userId: owner.userId });
  const row = await db.practitionerProfile.findUniqueOrThrow({
    where: { id: owner.id },
    select: { photoKey: true },
  });
  if (!row.photoKey) throw new NotFoundError();
  await db.$transaction((tx) =>
    writeAudit(tx, actor, {
      action: "practitioner.photo_view",
      targetType: "PractitionerProfile",
      targetId: owner.id,
      ...ctx,
    }),
  );
  const opened = await openObject(row.photoKey);
  if (!opened) throw new NotFoundError();
  return opened;
}

// ------------------------------------------------------------------ credentials

const credentialFields = {
  type: z.enum(["IDENTITY", "QUALIFICATION", "REGISTRATION", "TRAINING"], {
    error: "Choose a credential type.",
  }),
  title: requiredPlain(120, "Title"),
  issuer: requiredPlain(120, "Issuer"),
  number: optionalPlain(60),
  issuedAt: optionalDate,
  expiresAt: optionalDate,
  isRequired: checkbox,
  showToCustomers: checkbox,
};

const datesInOrder = (v: { issuedAt: string | null; expiresAt: string | null }) =>
  v.issuedAt === null || v.expiresAt === null || v.issuedAt <= v.expiresAt;

export const addCredentialSchema = z
  .strictObject({ practitionerId: z.uuid(), ...credentialFields })
  .refine(datesInOrder, {
    error: "The expiry date must be after the issue date.",
    path: ["expiresAt"],
  });

export const updateCredentialSchema = z
  .strictObject({ credentialId: z.uuid(), ...credentialFields })
  .refine(datesInOrder, {
    error: "The expiry date must be after the issue date.",
    path: ["expiresAt"],
  });

/** Keeps identityVerifiedAt in step with the verified IDENTITY credentials. */
async function syncIdentity(tx: Tx, practitionerId: string, now: Date): Promise<void> {
  const today = dateOnlyToDb(istDateString(now));
  const verifiedIdentity = await tx.credential.count({
    where: {
      practitionerId,
      type: "IDENTITY",
      verifiedAt: { not: null },
      OR: [{ expiresAt: null }, { expiresAt: { gte: today } }],
    },
  });
  const profile = await tx.practitionerProfile.findUniqueOrThrow({
    where: { id: practitionerId },
    select: { identityVerifiedAt: true },
  });
  if (verifiedIdentity > 0 && !profile.identityVerifiedAt) {
    await tx.practitionerProfile.update({
      where: { id: practitionerId },
      data: { identityVerifiedAt: now },
    });
  } else if (verifiedIdentity === 0 && profile.identityVerifiedAt) {
    await tx.practitionerProfile.update({
      where: { id: practitionerId },
      data: { identityVerifiedAt: null },
    });
  }
}

/** ADMIN only. New credentials start unverified. */
export async function addCredential(
  actor: Actor,
  input: unknown,
  ctx?: RequestContext,
): Promise<{ id: string }> {
  const data = parseInput(addCredentialSchema, input);
  const owner = await practitionerOwner(db, data.practitionerId);
  authorize(actor, "practitioner.manage", { type: "practitioner", userId: owner.userId });
  return db.$transaction(async (tx) => {
    const cred = await tx.credential.create({
      data: {
        practitionerId: owner.id,
        type: data.type,
        title: data.title,
        issuer: data.issuer,
        number: data.number,
        issuedAt: data.issuedAt ? dateOnlyToDb(data.issuedAt) : null,
        expiresAt: data.expiresAt ? dateOnlyToDb(data.expiresAt) : null,
        isRequired: data.isRequired,
        showToCustomers: data.showToCustomers,
        documentKeys: [],
      },
      select: { id: true },
    });
    await writeAudit(tx, actor, {
      action: "credential.add",
      targetType: "Credential",
      targetId: cred.id,
      metadata: { practitionerId: owner.id, type: data.type },
      ...ctx,
    });
    return cred;
  });
}

async function credentialOwner(
  client: Pick<Tx, "credential">,
  credentialId: unknown,
): Promise<{ id: string; practitionerId: string; userId: string }> {
  const id = z.uuid().safeParse(credentialId);
  if (!id.success) throw new NotFoundError();
  const row = await client.credential.findUnique({
    where: { id: id.data },
    select: { id: true, practitionerId: true, practitioner: { select: { userId: true } } },
  });
  if (!row) throw new NotFoundError();
  return { id: row.id, practitionerId: row.practitionerId, userId: row.practitioner.userId };
}

/**
 * ADMIN only. Changing what the credential says (type, title, issuer,
 * number or dates) clears its verification, so a renewed credential must be
 * verified again. Changing only "required" or "show to customers" does not.
 */
export async function updateCredential(
  actor: Actor,
  input: unknown,
  ctx?: RequestContext,
  now: Date = new Date(),
): Promise<{ verificationCleared: boolean }> {
  const data = parseInput(updateCredentialSchema, input);
  const owner = await credentialOwner(db, data.credentialId);
  authorize(actor, "practitioner.manage", { type: "practitioner", userId: owner.userId });
  return db.$transaction(async (tx) => {
    const cur = await tx.credential.findUniqueOrThrow({ where: { id: owner.id } });
    const issuedAt = data.issuedAt ? dateOnlyToDb(data.issuedAt) : null;
    const expiresAt = data.expiresAt ? dateOnlyToDb(data.expiresAt) : null;
    const substantive =
      cur.type !== data.type ||
      cur.title !== data.title ||
      cur.issuer !== data.issuer ||
      cur.number !== data.number ||
      cur.issuedAt?.getTime() !== issuedAt?.getTime() ||
      cur.expiresAt?.getTime() !== expiresAt?.getTime();
    await tx.credential.update({
      where: { id: owner.id },
      data: {
        type: data.type,
        title: data.title,
        issuer: data.issuer,
        number: data.number,
        issuedAt,
        expiresAt,
        isRequired: data.isRequired,
        showToCustomers: data.showToCustomers,
        ...(substantive
          ? { verifiedAt: null, verifiedByUserId: null, expiryWarnedAt: null, lapsedAt: null }
          : {}),
      },
    });
    if (substantive) await syncIdentity(tx, owner.practitionerId, now);
    await writeAudit(tx, actor, {
      action: "credential.update",
      targetType: "Credential",
      targetId: owner.id,
      metadata: {
        practitionerId: owner.practitionerId,
        verificationCleared: substantive && cur.verifiedAt !== null,
      },
      ...ctx,
    });
    return { verificationCleared: substantive && cur.verifiedAt !== null };
  });
}

export const verifySchema = z.strictObject({ credentialId: z.uuid() });

/**
 * ADMIN only, never their own record. An expired credential cannot be
 * verified (renew it first by entering the new expiry date).
 */
export async function verifyCredential(
  actor: Actor,
  input: unknown,
  ctx?: RequestContext,
  now: Date = new Date(),
): Promise<void> {
  const data = parseInput(verifySchema, input);
  const owner = await credentialOwner(db, data.credentialId);
  authorize(actor, "practitioner.verify", { type: "practitioner", userId: owner.userId });
  await db.$transaction(async (tx) => {
    const cur = await tx.credential.findUniqueOrThrow({ where: { id: owner.id } });
    if (cur.expiresAt && dbDateToString(cur.expiresAt) < istDateString(now)) {
      throw fieldError(
        "credentialId",
        "This credential has expired. Enter the renewed dates first.",
      );
    }
    if (cur.verifiedAt) return;
    await tx.credential.update({
      where: { id: owner.id },
      data: { verifiedAt: now, verifiedByUserId: actor.userId, lapsedAt: null },
    });
    await syncIdentity(tx, owner.practitionerId, now);
    await writeAudit(tx, actor, {
      action: "credential.verify",
      targetType: "Credential",
      targetId: owner.id,
      metadata: { practitionerId: owner.practitionerId, type: cur.type },
      ...ctx,
    });
  });
}

/** ADMIN only. Adds a PDF, JPG or PNG (at most 5 MB, checked by content). */
export async function addCredentialDocument(
  actor: Actor,
  credentialId: unknown,
  file: unknown,
  ctx?: RequestContext,
): Promise<void> {
  const owner = await credentialOwner(db, credentialId);
  authorize(actor, "practitioner.manage", { type: "practitioner", userId: owner.userId });
  const count = (
    await db.credential.findUniqueOrThrow({
      where: { id: owner.id },
      select: { documentKeys: true },
    })
  ).documentKeys.length;
  if (count >= MAX_DOCUMENTS_PER_CREDENTIAL) {
    throw fieldError(
      "file",
      `A credential can have at most ${MAX_DOCUMENTS_PER_CREDENTIAL} documents.`,
    );
  }
  const { key, kind } = await storeUpload(file, ["pdf", "jpg", "png"], "cred");
  await db.$transaction(async (tx) => {
    await tx.credential.update({
      where: { id: owner.id },
      data: { documentKeys: { push: key } },
    });
    await writeAudit(tx, actor, {
      action: "credential.document_upload",
      targetType: "Credential",
      targetId: owner.id,
      metadata: { practitionerId: owner.practitionerId, kind },
      ...ctx,
    });
  });
}

/**
 * ADMIN, or the practitioner who owns the credential. Every view is written
 * to the audit log, then a link that expires in minutes is issued.
 */
export async function openCredentialDocument(
  actor: Actor,
  credentialId: unknown,
  index: unknown,
  ctx?: RequestContext,
): Promise<OpenedObject> {
  const owner = await credentialOwner(db, credentialId);
  authorizeOr404(actor, "practitioner.readCredentialDocs", {
    type: "practitioner",
    userId: owner.userId,
  });
  const i = z.coerce.number().int().min(0).max(MAX_DOCUMENTS_PER_CREDENTIAL).safeParse(index);
  if (!i.success) throw new NotFoundError();
  const row = await db.credential.findUniqueOrThrow({
    where: { id: owner.id },
    select: { documentKeys: true },
  });
  const key = row.documentKeys[i.data];
  if (!key) throw new NotFoundError();
  await db.$transaction((tx) =>
    writeAudit(tx, actor, {
      action: "credential.document_view",
      targetType: "Credential",
      targetId: owner.id,
      metadata: { practitionerId: owner.practitionerId, index: i.data },
      ...ctx,
    }),
  );
  const opened = await openObject(key);
  if (!opened) throw new NotFoundError();
  return opened;
}

// ------------------------------------------------------------------ service approvals

export const approveSchema = z.strictObject({
  practitionerId: z.uuid(),
  serviceId: z.uuid({ error: "Choose a service." }),
  scopeNotes: optionalPlain(500, true),
});

export class AlreadyApprovedError extends Error {
  readonly code = "ALREADY_APPROVED";
  constructor() {
    super("This practitioner is already approved for that service.");
    this.name = "AlreadyApprovedError";
  }
}

/**
 * ADMIN only, never on their own record. A practitioner can never be
 * approved for a service blocked by the wet cupping guard.
 */
export async function approveService(
  actor: Actor,
  input: unknown,
  ctx?: RequestContext,
): Promise<{ id: string }> {
  const data = parseInput(approveSchema, input);
  const owner = await practitionerOwner(db, data.practitionerId);
  authorize(actor, "practitioner.verify", { type: "practitioner", userId: owner.userId });
  return db.$transaction(async (tx) => {
    const service = await tx.service.findUnique({
      where: { id: data.serviceId },
      select: { name: true, slug: true },
    });
    if (!service) throw fieldError("serviceId", "Choose a service.");
    assertServiceAllowed(service);
    const existing = await tx.serviceApproval.findFirst({
      where: { practitionerId: owner.id, serviceId: data.serviceId, revokedAt: null },
      select: { id: true },
    });
    if (existing) throw new AlreadyApprovedError();
    const approval = await tx.serviceApproval.create({
      data: {
        practitionerId: owner.id,
        serviceId: data.serviceId,
        approvedByUserId: actor.userId,
        scopeNotes: data.scopeNotes,
      },
      select: { id: true },
    });
    await writeAudit(tx, actor, {
      action: "service_approval.grant",
      targetType: "ServiceApproval",
      targetId: approval.id,
      metadata: { practitionerId: owner.id, serviceId: data.serviceId },
      ...ctx,
    });
    return approval;
  });
}

/** ADMIN only. */
export async function revokeServiceApproval(
  actor: Actor,
  approvalId: unknown,
  ctx?: RequestContext,
  now: Date = new Date(),
): Promise<void> {
  const id = z.uuid().safeParse(approvalId);
  if (!id.success) throw new NotFoundError();
  const approval = await db.serviceApproval.findUnique({
    where: { id: id.data },
    select: {
      id: true,
      revokedAt: true,
      serviceId: true,
      practitioner: { select: { id: true, userId: true } },
    },
  });
  if (!approval) throw new NotFoundError();
  authorize(actor, "practitioner.verify", {
    type: "practitioner",
    userId: approval.practitioner.userId,
  });
  if (approval.revokedAt) return;
  await db.$transaction(async (tx) => {
    await tx.serviceApproval.update({
      where: { id: approval.id },
      data: { revokedAt: now, revokedByUserId: actor.userId },
    });
    await writeAudit(tx, actor, {
      action: "service_approval.revoke",
      targetType: "ServiceApproval",
      targetId: approval.id,
      metadata: { practitionerId: approval.practitioner.id, serviceId: approval.serviceId },
      ...ctx,
    });
  });
}

// ------------------------------------------------------------------ service area

const MAX_PINS_PER_ADD = 200;

export const addPinsSchema = z.strictObject({
  practitionerId: z.uuid(),
  pinCodes: z.string().max(MAX_PINS_PER_ADD * 8),
});

/**
 * ADMIN only. Pin codes separated by commas, spaces or new lines. Each must
 * already be an active coverage area.
 */
export async function addPractitionerPinCodes(
  actor: Actor,
  input: unknown,
  ctx?: RequestContext,
): Promise<{ added: number }> {
  const data = parseInput(addPinsSchema, input);
  const owner = await practitionerOwner(db, data.practitionerId);
  authorize(actor, "practitioner.manage", { type: "practitioner", userId: owner.userId });
  const pins = [...new Set(data.pinCodes.split(/[\s,]+/).filter(Boolean))];
  if (pins.length === 0) throw fieldError("pinCodes", "Enter at least one pin code.");
  if (pins.length > MAX_PINS_PER_ADD) {
    throw fieldError("pinCodes", `Add at most ${MAX_PINS_PER_ADD} pin codes at a time.`);
  }
  const bad = pins.filter((p) => !/^[1-9]\d{5}$/.test(p));
  if (bad.length > 0)
    throw fieldError("pinCodes", "Each pin code must be 6 digits and not start with 0.");
  const known = new Set(
    (
      await db.coverageArea.findMany({
        where: { pinCode: { in: pins }, isActive: true },
        select: { pinCode: true },
      })
    ).map((a) => a.pinCode),
  );
  const missing = pins.filter((p) => !known.has(p));
  if (missing.length > 0) {
    throw fieldError(
      "pinCodes",
      `Not in the active coverage list: ${missing.slice(0, 10).join(", ")}${missing.length > 10 ? "…" : ""}. Add them under Coverage areas first.`,
    );
  }
  return db.$transaction(async (tx) => {
    const res = await tx.practitionerCoverage.createMany({
      data: pins.map((pinCode) => ({ practitionerId: owner.id, pinCode })),
      skipDuplicates: true,
    });
    await writeAudit(tx, actor, {
      action: "practitioner.area_add",
      targetType: "PractitionerProfile",
      targetId: owner.id,
      metadata: { added: res.count },
      ...ctx,
    });
    return { added: res.count };
  });
}

export const removePinSchema = z.strictObject({
  practitionerId: z.uuid(),
  pinCode: z.string().regex(/^[1-9]\d{5}$/),
});

/** ADMIN only. */
export async function removePractitionerPinCode(
  actor: Actor,
  input: unknown,
  ctx?: RequestContext,
): Promise<void> {
  const data = parseInput(removePinSchema, input);
  const owner = await practitionerOwner(db, data.practitionerId);
  authorize(actor, "practitioner.manage", { type: "practitioner", userId: owner.userId });
  await db.$transaction(async (tx) => {
    await tx.practitionerCoverage.deleteMany({
      where: { practitionerId: owner.id, pinCode: data.pinCode },
    });
    await writeAudit(tx, actor, {
      action: "practitioner.area_remove",
      targetType: "PractitionerProfile",
      targetId: owner.id,
      metadata: { pinCode: data.pinCode },
      ...ctx,
    });
  });
}

// ------------------------------------------------------------------ status

export const statusSchema = z.strictObject({
  practitionerId: z.uuid(),
  status: z.enum(["APPLIED", "UNDER_REVIEW", "VERIFIED", "SUSPENDED"]),
  totpCode: z.string().max(20).optional(),
});

export class PractitionerStatusError extends Error {
  readonly code = "PRACTITIONER_STATUS";
  constructor(message: string) {
    super(message);
    this.name = "PractitionerStatusError";
  }
}

/**
 * ADMIN only, never on their own record. Follows the status flow in
 * src/server/practitioners/status.ts. Marking VERIFIED needs a fresh
 * two-step code and a verified identity and qualification, with every
 * required credential verified and in date.
 */
export async function changePractitionerStatus(
  actor: Actor,
  input: unknown,
  ctx: RequestContext,
  now: Date = new Date(),
): Promise<PractitionerStatus> {
  const data = parseInput(statusSchema, input);
  const owner = await practitionerOwner(db, data.practitionerId);
  authorize(actor, "practitioner.verify", { type: "practitioner", userId: owner.userId });
  if (data.status === "VERIFIED") await assertFreshTotp(actor, data.totpCode, ctx, now);
  return db.$transaction(async (tx) => {
    const row = await tx.practitionerProfile.findUniqueOrThrow({
      where: { id: owner.id },
      include: recordInclude,
    });
    if (!canTransitionPractitioner(row.status, data.status)) {
      throw new PractitionerStatusError(
        `A practitioner cannot move from ${row.status.toLowerCase().replace("_", " ")} to ${data.status.toLowerCase().replace("_", " ")}.`,
      );
    }
    if (data.status === "VERIFIED") {
      const blockers = blockersFor(row, now);
      if (blockers.length > 0) {
        throw new PractitionerStatusError(blockers.map((b) => VERIFY_BLOCKERS[b]).join(" "));
      }
    }
    const updated = await tx.practitionerProfile.updateMany({
      where: { id: owner.id, status: row.status },
      data: {
        status: data.status,
        ...(data.status === "VERIFIED" ? { verifiedByUserId: actor.userId } : {}),
      },
    });
    if (updated.count !== 1)
      throw new PractitionerStatusError("The record changed. Reload and try again.");
    await writeAudit(tx, actor, {
      action: "practitioner.status_change",
      targetType: "PractitionerProfile",
      targetId: owner.id,
      metadata: { from: row.status, to: data.status },
      ...ctx,
    });
    return data.status;
  });
}

// ------------------------------------------------------------------ credential expiry

/**
 * The scheduled job (src/app/api/cron/credential-expiry). Flags credentials
 * that expire within EXPIRY_WARNING_DAYS (a warning for admins) and those
 * that have expired. Eligibility does not wait for this job: it compares
 * expiry dates itself, so an expired required credential blocks assignment
 * from the day after it expires.
 */
export async function runCredentialExpiryJob(
  now: Date = new Date(),
): Promise<{ warned: number; lapsed: number; identityCleared: number }> {
  const today = dateOnlyToDb(istDateString(now));
  const warnBy = dateOnlyToDb(addDays(istDateString(now), EXPIRY_WARNING_DAYS));
  return db.$transaction(async (tx) => {
    const expiring = await tx.credential.findMany({
      where: { expiryWarnedAt: null, expiresAt: { gte: today, lte: warnBy } },
      select: { id: true, practitionerId: true },
      take: 5000,
    });
    const lapsed = await tx.credential.findMany({
      where: { lapsedAt: null, expiresAt: { lt: today } },
      select: { id: true, practitionerId: true, type: true },
      take: 5000,
    });
    if (expiring.length > 0) {
      await tx.credential.updateMany({
        where: { id: { in: expiring.map((c) => c.id) } },
        data: { expiryWarnedAt: now },
      });
    }
    if (lapsed.length > 0) {
      await tx.credential.updateMany({
        where: { id: { in: lapsed.map((c) => c.id) } },
        data: { lapsedAt: now, expiryWarnedAt: now },
      });
    }
    for (const c of expiring) {
      await writeAudit(tx, "SYSTEM", {
        action: "credential.expiry_warning",
        targetType: "Credential",
        targetId: c.id,
        metadata: { practitionerId: c.practitionerId },
      });
    }
    let identityCleared = 0;
    for (const c of lapsed) {
      await writeAudit(tx, "SYSTEM", {
        action: "credential.lapsed",
        targetType: "Credential",
        targetId: c.id,
        metadata: { practitionerId: c.practitionerId },
      });
      if (c.type === "IDENTITY") {
        const before = await tx.practitionerProfile.findUniqueOrThrow({
          where: { id: c.practitionerId },
          select: { identityVerifiedAt: true },
        });
        await syncIdentity(tx, c.practitionerId, now);
        const after = await tx.practitionerProfile.findUniqueOrThrow({
          where: { id: c.practitionerId },
          select: { identityVerifiedAt: true },
        });
        if (before.identityVerifiedAt && !after.identityVerifiedAt) identityCleared += 1;
      }
    }
    return { warned: expiring.length, lapsed: lapsed.length, identityCleared };
  });
}

/** REPRESENTATIVE and ADMIN. Credentials that have expired or expire within EXPIRY_WARNING_DAYS. */
export async function listCredentialAlerts(
  actor: Actor,
  now: Date = new Date(),
): Promise<CredentialAlertDTO[]> {
  authorize(actor, "practitioner.list", SYSTEM);
  const today = istDateString(now);
  const warnBy = addDays(today, EXPIRY_WARNING_DAYS);
  const rows = await db.credential.findMany({
    where: { expiresAt: { lte: dateOnlyToDb(warnBy) } },
    orderBy: { expiresAt: "asc" },
    include: { practitioner: { select: { displayName: true } } },
    take: 500,
  });
  return rows.map((c) => {
    const expiresAt = dbDateToString(c.expiresAt!);
    return {
      credentialId: c.id,
      practitionerId: c.practitionerId,
      practitionerName: c.practitioner.displayName,
      title: c.title,
      type: c.type,
      expiresAt,
      expiry: expiryState(expiresAt, today, warnBy),
      isRequired: c.isRequired,
    };
  });
}
