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
    rules: {
      // Public repository functions take an `_actor` they do not need yet, so
      // every call site passes one (CLAUDE.md: every function receives an actor).
      "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_" }],
    },
  },
  {
    // Unsafe raw SQL is banned everywhere, scripts and tests included
    // (CLAUDE.md security rule 9). CI also runs scripts/check-unsafe-sql.mjs.
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "MemberExpression[property.name=/^\\$(queryRawUnsafe|executeRawUnsafe)$/]",
          message:
            "Unsafe raw SQL is banned. Use the $queryRaw`...` / $executeRaw`...` tagged templates.",
        },
        {
          selector: "MemberExpression[object.name='Prisma'][property.name='raw']",
          message: "Prisma.raw is banned. Use Prisma.sql tagged templates.",
        },
      ],
    },
  },
  {
    // Database access goes through src/server/repositories (CLAUDE.md conventions).
    files: ["src/app/**", "src/components/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@/server/db",
              message: "UI and route handlers must call src/server/repositories.",
            },
            {
              name: "@/lib/env.schema",
              message: "Import @/lib/env (server) or @/lib/public-env (browser) instead.",
            },
          ],
          patterns: [
            {
              group: ["@/generated/prisma/client", "@prisma/*"],
              message: "Use src/server/repositories.",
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
      "tests/**",
      "*.config.{ts,mjs}",
      "scripts/**",
      "prisma/**",
    ],
    rules: {
      "no-restricted-properties": "off",
      "no-restricted-imports": "off",
    },
  },
  globalIgnores([
    "src/generated/**",
    ".next/**",
    "out/**",
    "build/**",
    "coverage/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
