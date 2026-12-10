/**
 * Bot check adapter (Cloudflare Turnstile). CLAUDE.md: external services go
 * through src/lib/providers.
 *
 * TODO(Part 11): verify the token with Turnstile's siteverify API using
 * TURNSTILE_SECRET_KEY, and render the widget on the booking form. The call
 * site in the booking service is already in place; until Part 11 every
 * request passes.
 */
import "server-only";

export class BotCheckFailedError extends Error {
  readonly code = "BOT_CHECK_FAILED";
  constructor() {
    super("We could not check that this request came from a person. Please try again.");
    this.name = "BotCheckFailedError";
  }
}

export async function verifyBotCheck(
  _token: string | undefined,
  _ipHash: string | null,
): Promise<boolean> {
  return true;
}
