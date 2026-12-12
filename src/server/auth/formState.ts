/** State returned by form server actions to the client form. Safe to show. */
export interface FormState {
  status: "idle" | "ok" | "error";
  message?: string;
  fieldErrors?: Record<string, string[]>;
  requestId?: string;
  /** Shown once after 2FA set-up or regeneration; never stored in clear. */
  recoveryCodes?: string[];
  /** Non-secret values to put back in the form after an error (never passwords or codes). */
  values?: Record<string, string>;
  /** Part 11: the next attempt must include the Turnstile check (sign-in after failures). */
  botCheck?: boolean;
}

export const IDLE: FormState = { status: "idle" };
