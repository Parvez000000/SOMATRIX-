/**
 * Runs once when a Next.js server instance starts. Loading the env module
 * here validates every variable before the first request, so a bad
 * configuration stops the server immediately with a clear message.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    try {
      await import("./lib/env");
    } catch (error) {
      // EnvValidationError messages name variables only, never values.
      const message = error instanceof Error ? error.message : "Invalid environment configuration";
      console.error(`\n[somatrix] ${message}\n`);
      process.exit(1);
    }
  }
}
