/**
 * Message helper for representatives (Part 7). Reads only what a message may
 * contain (no address, no mobile number, no health text), so opening it
 * needs no contact-view audit entry. Logging a sent message writes a
 * CommunicationLog entry that names the template, never the text.
 */
import "server-only";

import { z } from "zod";

import { publicEnv } from "@/lib/public-env";
import { formatReferenceCode } from "@/lib/utils/referenceCode";
import { dbDateToString } from "@/lib/utils/time";
import { type Actor, OPERATIONS_ROLES, requireRole } from "@/server/authz/actor";
import { authorize, authorizeOr404 } from "@/server/authz/can";
import {
  buildMessage,
  MESSAGE_TEMPLATES,
  type MessageFacts,
  type MessageTemplate,
  sentNote,
  templatesFor,
} from "@/server/bookings/messages";
import { db } from "@/server/db";
import { NotFoundError, parseInput } from "@/server/errors";

import { addEvent, COMM_NOTE_CONTEXT } from "./bookingOps";
import { loadSettings } from "./settings";
import { fieldCipher } from "@/lib/security/fieldCipher";

export interface MessageDraftDTO {
  template: MessageTemplate;
  text: string;
}

async function factsFor(actor: Actor, bookingId: string): Promise<MessageFacts> {
  const b = await db.booking.findUnique({
    where: { id: bookingId },
    select: {
      userId: true,
      referenceCode: true,
      contactName: true,
      status: true,
      preferredDate: true,
      preferredTimeSlot: true,
      arrivalWindowStart: true,
      arrivalWindowEnd: true,
      quotedFeePaise: true,
      requestedService: { select: { name: true } },
      finalService: { select: { name: true } },
      assignedPractitioner: {
        select: {
          userId: true,
          displayName: true,
          credentials: {
            where: { showToCustomers: true, verifiedAt: { not: null } },
            select: { title: true, issuer: true },
            orderBy: { createdAt: "asc" },
          },
        },
      },
    },
  });
  if (!b) throw new NotFoundError();
  authorizeOr404(actor, "booking.read.staff", {
    type: "booking",
    customerUserId: b.userId,
    assignedPractitionerUserId: b.assignedPractitioner?.userId ?? null,
  });
  const settings = await loadSettings();
  return {
    contactName: b.contactName,
    reference: formatReferenceCode(b.referenceCode),
    serviceName: b.finalService?.name ?? b.requestedService?.name ?? null,
    preferredDate: dbDateToString(b.preferredDate),
    preferredTimeSlot: b.preferredTimeSlot,
    practitioner: b.assignedPractitioner
      ? {
          displayName: b.assignedPractitioner.displayName,
          credentials: b.assignedPractitioner.credentials,
        }
      : null,
    arrivalWindowStart: b.arrivalWindowStart,
    arrivalWindowEnd: b.arrivalWindowEnd,
    quotedFeePaise: b.quotedFeePaise,
    status: b.status,
    cancellationChargePaise: settings.cancellationChargePaise,
    rescheduleChargePaise: settings.rescheduleChargePaise,
    supportPhone: publicEnv.NEXT_PUBLIC_SUPPORT_PHONE ?? null,
  };
}

/** REPRESENTATIVE or ADMIN. The messages that fit the booking's state, ready to copy. */
export async function getMessageDrafts(
  actor: Actor,
  bookingId: unknown,
): Promise<MessageDraftDTO[]> {
  requireRole(actor, OPERATIONS_ROLES);
  const id = parseInput(z.uuid(), bookingId);
  const facts = await factsFor(actor, id);
  return templatesFor(facts).map((template) => ({ template, text: buildMessage(template, facts) }));
}

export const logSentSchema = z.strictObject({
  bookingId: z.uuid(),
  template: z.enum(MESSAGE_TEMPLATES),
  channel: z.enum(["CALL", "WHATSAPP", "SMS", "OTHER"], { error: "Choose how you sent it." }),
});

/** REPRESENTATIVE or ADMIN. Records that a message was sent by hand. */
export async function logMessageSent(
  actor: Actor,
  input: unknown,
  now: Date = new Date(),
): Promise<void> {
  requireRole(actor, OPERATIONS_ROLES);
  const data = parseInput(logSentSchema, input);
  const b = await db.booking.findUnique({
    where: { id: data.bookingId },
    select: { id: true, userId: true, assignedPractitioner: { select: { userId: true } } },
  });
  if (!b) throw new NotFoundError();
  authorize(actor, "communication.log", {
    type: "booking",
    customerUserId: b.userId,
    assignedPractitionerUserId: b.assignedPractitioner?.userId ?? null,
  });
  await db.$transaction(async (tx) => {
    await tx.communicationLog.create({
      data: {
        bookingId: b.id,
        channel: data.channel,
        direction: "OUTBOUND",
        noteEnc: fieldCipher.encrypt(sentNote(data.template, now), COMM_NOTE_CONTEXT),
        byUserId: actor.userId,
        at: now,
      },
    });
    await addEvent(
      tx,
      actor,
      b.id,
      {
        type: "COMMUNICATION_LOGGED",
        metadata: { channel: data.channel, template: data.template },
      },
      now,
    );
  });
}
