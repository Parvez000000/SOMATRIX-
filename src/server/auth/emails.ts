/**
 * Text of the account emails. Plain text, short, no personal data beyond the
 * greeting. Links carry a single-use token and are built from APP_URL only.
 */
import "server-only";

import { env } from "@/lib/env";
import type { EmailMessage } from "@/lib/providers/email";
import { sanitizeText } from "@/lib/validation/text";

const SITE = env.NEXT_PUBLIC_SITE_NAME;

/** A name for the greeting: plain, one line, short (names saved before Part 10 may be anything). */
function greetingName(name: string): string {
  return (
    sanitizeText(name)
      .replace(/[^\p{L}\p{M} .'’-]/gu, "")
      .slice(0, 80)
      .trim() || "there"
  );
}

function link(path: string, token: string): string {
  const url = new URL(path, env.APP_URL);
  url.searchParams.set("token", token);
  return url.toString();
}

const FOOTER = `\n\nIf you did not expect this email, you can ignore it.\n\n${SITE}`;

export function verificationEmail(to: string, name: string, token: string): EmailMessage {
  return {
    to,
    subject: `Confirm your email for ${SITE}`,
    text:
      `Hello ${greetingName(name)},\n\nPlease confirm your email address by opening this link and pressing the button on the page. ` +
      `The link works once and expires in 24 hours.\n\n${link("/verify-email", token)}` +
      FOOTER,
  };
}

export function accountExistsEmail(to: string): EmailMessage {
  return {
    to,
    subject: `Someone tried to create a ${SITE} account with your email`,
    text:
      `Hello,\n\nSomeone tried to create a new ${SITE} account with this email address, but you already have one. ` +
      `You can sign in at ${new URL("/login", env.APP_URL).toString()}. If you have forgotten your password, ` +
      `use "Forgot password" on that page.` +
      FOOTER,
  };
}

export function passwordResetEmail(to: string, token: string): EmailMessage {
  return {
    to,
    subject: `Reset your ${SITE} password`,
    text:
      `Hello,\n\nUse this link to choose a new password. It works once and expires in 30 minutes.\n\n` +
      `${link("/reset-password", token)}` +
      FOOTER,
  };
}

const ROLE_LABEL = {
  ADMIN: "an administrator",
  REPRESENTATIVE: "a representative",
  PRACTITIONER: "a practitioner",
} as const;

export function invitationEmail(
  to: string,
  name: string,
  role: keyof typeof ROLE_LABEL,
  token: string,
): EmailMessage {
  const needs2fa = role !== "PRACTITIONER";
  return {
    to,
    subject: `You have been invited to ${SITE}`,
    text:
      `Hello ${greetingName(name)},\n\nYou have been invited to join ${SITE} as ${ROLE_LABEL[role]}. ` +
      `Open this link to set your password. It works once and expires in 48 hours.\n\n` +
      `${link("/invite", token)}` +
      (needs2fa
        ? `\n\nAfter you sign in for the first time you will set up two-step verification with an authenticator app.`
        : "") +
      FOOTER,
  };
}
