import type { Instrumentation } from "next";

/**
 * Runs once when a Next.js server instance starts. Loading the env module
 * here validates every variable before the first request, so a bad
 * configuration stops the server immediately with a clear message.
 *
 * Outside development it also checks that the database role is
 * least-privilege and the connection uses TLS (docs/DATABASE.md).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  let appEnv: string;
  try {
    const { env } = await import("./lib/env");
    appEnv = env.APP_ENV;
  } catch (error) {
    // EnvValidationError messages name variables only, never values.
    const message = error instanceof Error ? error.message : "Invalid environment configuration";
    console.error(`\n[somatrix] ${message}\n`);
    process.exit(1);
  }

  if (appEnv !== "development") {
    // Part 12: error messages (which can quote personal data) never reach the logs.
    const { installLogScrubbing } = await import("./lib/security/logScrub");
    installLogScrubbing();

    let problems: string[];
    try {
      const { checkDatabasePrivileges } = await import("./server/repositories/dbPrivileges");
      ({ problems } = await checkDatabasePrivileges({ requireSsl: true }));
    } catch {
      // The database may be briefly unreachable at boot. Requests will fail on
      // their own; do not crash-loop. Never log the error (it can carry the URL).
      console.warn("[somatrix] Could not verify database privileges at start-up.");
      return;
    }
    if (problems.length > 0) {
      console.error(
        "\n[somatrix] Refusing to start: database access is not hardened (see docs/DATABASE.md):\n" +
          problems.map((p) => `  - ${p}`).join("\n") +
          "\n",
      );
      process.exit(1);
    }
  }
}

/**
 * Part 12: called by Next.js for every error thrown while rendering a page,
 * a route handler or a server action. Logs one line that ties the error
 * page's reference (the digest) to the request id, with the route and the
 * error's class name only: never the message or stack, which can quote
 * database arguments, form input or tokens. Customers only ever see the
 * generic error page with the reference.
 */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  const digest =
    typeof error === "object" && error !== null && "digest" in error
      ? String((error as { digest: unknown }).digest).slice(0, 40)
      : "-";
  const name = error instanceof Error ? error.name.replace(/[^\w]/g, "").slice(0, 40) : "unknown";
  const rawId = request.headers["x-request-id"];
  const requestId = typeof rawId === "string" && /^[0-9a-f-]{36}$/.test(rawId) ? rawId : "-";
  const route = (context.routePath ?? "-").replace(/[^\w/[\]().@-]/g, "").slice(0, 120);
  console.error(
    `[request-error] reference=${digest} request=${requestId} route=${route} type=${context.routeType ?? "-"} error=${name}`,
  );
};
