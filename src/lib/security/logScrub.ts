/**
 * Part 12: keeps personal data out of server logs outside development.
 *
 * Next.js and libraries log thrown errors with console.error, and an error
 * message can quote what caused it: a database error can print the query's
 * arguments (an address, a mobile number, health text), a fetch error can
 * print a URL with a token. Outside development, any Error passed to
 * console.error / console.warn is reduced to its class name, its code (such
 * as a Prisma P2002) and its stack frames, without the message. Plain
 * strings pass through unchanged: the app's own log lines are short tags
 * with ids and class names only (CLAUDE.md security rule 6).
 */

const MAX_FRAMES = 15;

/** One safe line (plus stack frames) for an Error, without its message. */
export function describeError(error: Error): string {
  const name = (error.name || "Error").replace(/[^\w]/g, "").slice(0, 60) || "Error";
  const code = (error as { code?: unknown }).code;
  const digest = (error as { digest?: unknown }).digest;
  const parts = [`[error] ${name}`];
  if (typeof code === "string" && /^[\w.-]{1,40}$/.test(code)) parts.push(`code=${code}`);
  if (typeof digest === "string" && /^[\w-]{1,40}$/.test(digest)) parts.push(`reference=${digest}`);
  parts.push("(message hidden outside development)");
  const frames = (error.stack ?? "")
    .split("\n")
    .filter((line) => /^\s+at\s/.test(line))
    .slice(0, MAX_FRAMES)
    // A frame names a function and a file; strip anything after the location.
    .map((line) => line.replace(/\s+\{[\s\S]*$/, ""));
  return [parts.join(" "), ...frames].join("\n");
}

/** Replace Error arguments with their safe description; leave the rest alone. */
export function scrubLogArgs(args: unknown[]): unknown[] {
  return args.map((arg) => {
    if (arg instanceof Error) return describeError(arg);
    if (arg !== null && typeof arg === "object" && !Array.isArray(arg)) {
      // Error-like objects (e.g. a library's plain-object errors) carry a message too.
      const o = arg as Record<string, unknown>;
      if (
        typeof o.message === "string" &&
        (typeof o.stack === "string" || typeof o.code === "string")
      ) {
        const e = new Error();
        e.name = typeof o.name === "string" ? o.name : "Error";
        e.stack = typeof o.stack === "string" ? o.stack : "";
        Object.assign(e, { code: o.code, digest: o.digest });
        return describeError(e);
      }
    }
    return arg;
  });
}

let installed = false;

/** Wrap console.error and console.warn for the rest of the process. Idempotent. */
export function installLogScrubbing(target: Pick<Console, "error" | "warn"> = console): void {
  if (installed && target === console) return;
  if (target === console) installed = true;
  for (const level of ["error", "warn"] as const) {
    const original = target[level].bind(target);
    target[level] = (...args: unknown[]) => original(...scrubLogArgs(args));
  }
}
