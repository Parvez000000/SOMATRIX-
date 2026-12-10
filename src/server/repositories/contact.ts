/**
 * Messages from the public contact form. The message may contain health
 * details, so it is encrypted at rest. Reading and handling messages comes
 * with the operations panel (Part 7).
 */
import "server-only";

import { z } from "zod";

import { fieldCipher } from "@/lib/security/fieldCipher";
import { indianMobile, requiredText } from "@/lib/validation/common";
import type { Actor } from "@/server/authz/actor";
import { db } from "@/server/db";
import { parseInput } from "@/server/errors";

export const CONTACT_MESSAGE_MAX = 1500;

const blankToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

export const contactMessageSchema = z
  .strictObject({
    name: requiredText(80, "Your name"),
    mobile: z.preprocess(blankToUndefined, indianMobile.optional()),
    email: z.preprocess(
      blankToUndefined,
      z
        .string()
        .trim()
        .max(254)
        .pipe(z.email({ error: "Enter an email address like name@example.com." }))
        .transform((v) => v.toLowerCase())
        .optional(),
    ),
    message: requiredText(CONTACT_MESSAGE_MAX, "Your message"),
  })
  .refine((v) => v.mobile !== undefined || v.email !== undefined, {
    error: "Give us a mobile number or an email address so we can reply.",
    path: ["mobile"],
  });

/** Anyone (guest included). Returns nothing the caller could use to read the message back. */
export async function createContactMessage(_actor: Actor, input: unknown): Promise<{ ok: true }> {
  const data = parseInput(contactMessageSchema, input);
  await db.contactMessage.create({
    data: {
      name: data.name,
      mobileE164: data.mobile ?? null,
      email: data.email ?? null,
      messageEnc: fieldCipher.encrypt(data.message, "ContactMessage.message"),
    },
    select: { id: true },
  });
  return { ok: true };
}
