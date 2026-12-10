import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

const resolve = {
  alias: {
    "@": fileURLToPath(new URL("./src", import.meta.url)),
    // `server-only` throws outside the React Server bundle. Tests run in
    // plain Node, so swap it for its no-op twin.
    "server-only": fileURLToPath(new URL("./node_modules/server-only/empty.js", import.meta.url)),
  },
};

export default defineConfig({
  resolve,
  test: {
    environment: "node",
    restoreMocks: true,
    projects: [
      {
        resolve,
        test: {
          name: "unit",
          environment: "node",
          include: ["src/**/*.test.ts", "tests/unit/**/*.test.ts"],
          restoreMocks: true,
        },
      },
      {
        // Integration tests against a real PostgreSQL (see tests/db/globalSetup.ts).
        resolve,
        test: {
          name: "db",
          environment: "node",
          include: ["tests/db/**/*.test.ts"],
          globalSetup: ["tests/db/globalSetup.ts"],
          setupFiles: ["tests/db/setupEnv.ts"],
          fileParallelism: false,
          testTimeout: 20_000,
          hookTimeout: 120_000,
        },
      },
    ],
  },
});
