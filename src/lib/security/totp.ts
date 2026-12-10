/**
 * TOTP (RFC 6238, 6 digits, 30 s) via otplib. Pure: no database. Replay
 * protection is the caller's job: store the returned time step and pass it
 * back as `afterTimeStep` next time.
 */
import { generateSecret, generateURI, verify } from "otplib";

/** One step either side, for small clock drift on phones. */
const TOLERANCE_SECONDS = 30;

export function generateTotpSecret(): string {
  return generateSecret();
}

export function totpUri(secret: string, accountLabel: string, issuer: string): string {
  return generateURI({ issuer, label: accountLabel, secret });
}

/** Normalises what a person typed: digits only. */
export function normaliseTotpInput(code: string): string {
  return code.replace(/[\s-]/g, "");
}

/**
 * Returns the matched time step, or null when the code is wrong, malformed or
 * already used (time step not after `afterTimeStep`).
 */
export async function verifyTotp(
  secret: string,
  code: string,
  opts: { afterTimeStep?: number | null; now?: Date } = {},
): Promise<number | null> {
  const token = normaliseTotpInput(code);
  if (!/^\d{6}$/.test(token)) return null;
  try {
    const result = await verify({
      secret,
      token,
      epochTolerance: TOLERANCE_SECONDS,
      ...(opts.afterTimeStep != null ? { afterTimeStep: opts.afterTimeStep } : {}),
      ...(opts.now ? { epoch: Math.floor(opts.now.getTime() / 1000) } : {}),
    });
    return result.valid && "timeStep" in result ? result.timeStep : null;
  } catch {
    return null;
  }
}
