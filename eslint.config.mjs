import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier/flat";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  prettier,
  {
    rules: {
      // Server env must only be read through src/lib/env.ts (CLAUDE.md security rule 5).
      "no-restricted-properties": [
        "error",
        {
          object: "process",
          property: "env",
          message: "Read configuration through @/lib/env (server) or @/lib/public-env (browser).",
        },
      ],
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@/lib/env.schema",
              message: "Import @/lib/env (server) or @/lib/public-env (browser) instead.",
            },
          ],
        },
      ],
    },
  },
  {
    // Files that are allowed to touch process.env / the raw schema.
    files: [
      "src/lib/env.ts",
      "src/lib/env.schema.ts",
      "src/lib/public-env.ts",
      "src/instrumentation.ts",
      "**/*.test.ts",
      "*.config.{ts,mjs}",
      "scripts/**",
    ],
    rules: {
      "no-restricted-properties": "off",
      "no-restricted-imports": "off",
    },
  },
  globalIgnores([".next/**", "out/**", "build/**", "coverage/**", "next-env.d.ts"]),
]);

export default eslintConfig;
