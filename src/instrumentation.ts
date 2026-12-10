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
