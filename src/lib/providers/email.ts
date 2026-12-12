/**
 * Email adapter (CLAUDE.md: external services go through src/lib/providers).
 * Email is used only for staff invitations, password resets and customer
 * account verification.
 *
 *  - Resend over HTTPS when EMAIL_API_KEY is set (required in staging and
 *    production; see src/lib/env.schema.ts).
 *  - In development without a key: each email is written to a file in the
 *    gitignored `.dev-outbox/` folder, never to the console, so links with
 *    tokens stay out of logs.
 *  - In tests: kept in memory (`testOutbox`).
 *
 * Failures are reported without the recipient or the body.
 */
import "server-only";

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { env } from "@/lib/env";
import { assertSafeEmailHeaders } from "@/lib/security/emailHeaders";

export { assertSafeEmailHeaders, UnsafeEmailError } from "@/lib/security/emailHeaders";

export interface EmailMessage {
  to: string;
  subject: string;
  /** Plain text. */
  text: string;
}

export interface EmailProvider {
  send(message: EmailMessage): Promise<void>;
}

export class EmailDeliveryError extends Error {
  constructor(status: number | string) {
    super(`Email delivery failed (${status})`);
    this.name = "EmailDeliveryError";
  }
}

const RESEND_ENDPOINT = "https://api.resend.com/emails";

function resendProvider(apiKey: string, from: string): EmailProvider {
  return {
    async send(message) {
      const res = await fetch(RESEND_ENDPOINT, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from,
          to: [message.to],
          subject: message.subject,
          text: message.text,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) throw new EmailDeliveryError(res.status);
    },
  };
}

/** Emails sent while NODE_ENV is test. */
export const testOutbox: EmailMessage[] = [];

const memoryProvider: EmailProvider = {
  async send(message) {
    testOutbox.push(message);
  },
};

const devOutboxProvider: EmailProvider = {
  async send(message) {
    const dir = join(process.cwd(), ".dev-outbox");
    await mkdir(dir, { recursive: true });
    const name = `${new Date().toISOString().replace(/[:.]/g, "-")}-${Math.random().toString(36).slice(2, 8)}.txt`;
    await writeFile(
      join(dir, name),
      `To: ${message.to}\nSubject: ${message.subject}\n\n${message.text}\n`,
      { mode: 0o600 },
    );
  },
};

let provider: EmailProvider | null = null;

export function emailProvider(): EmailProvider {
  if (provider) return provider;
  if (env.NODE_ENV === "test") provider = memoryProvider;
  else if (env.EMAIL_API_KEY && env.EMAIL_FROM) {
    provider = resendProvider(env.EMAIL_API_KEY, env.EMAIL_FROM);
  } else if (env.APP_ENV === "development") provider = devOutboxProvider;
  else throw new Error("Email provider is not configured");
  return provider;
}

/** Sends an email. Never throws to the caller's user-facing flow: logs a generic line instead. */
export async function sendEmailSafely(message: EmailMessage): Promise<boolean> {
  try {
    assertSafeEmailHeaders(message);
    await emailProvider().send(message);
    return true;
  } catch (err) {
    console.error("[email] send failed:", err instanceof Error ? err.name : "unknown");
    return false;
  }
}
