/**
 * npm run check:bundle
 *
 * Part 12: proves no secret reaches the browser or the repository. Runs
 * automatically after `npm run build` (postbuild) and in CI, so a leak fails
 * the build. Prints file names and variable names only, never a value.
 *
 * Browser-served output (.next/static, plus prerendered pages and RSC
 * payloads in .next/server/app) must not contain:
 *   - the actual value of any secret variable in this environment (and the
 *     password inside DATABASE_URL / Redis URLs, and each retired key);
 *   - common credential shapes (database URLs with passwords, private keys,
 *     provider key formats);
 *   - the NAME of any server secret (a sign that server config was bundled);
 *   - any source map file.
 * Repository text files must not contain the actual value of any secret.
 */
import { existsSync } from "node:fs";
import { join, relative } from "node:path";

import { SECRET_ENV_NAMES } from "../src/lib/env.schema";

import { secretParts } from "./release/envAudit";
import { lineAt, readText, repositoryTextFiles, toPosix, walk } from "./release/files";
import { loadReleaseEnv } from "./release/loadEnv";
import { findSecretPatterns } from "./release/secretPatterns";

const root = process.cwd();
const nextDir = join(root, ".next");
const staticDir = join(nextDir, "static");

if (!existsSync(staticDir)) {
  console.error("check:bundle: .next/static not found. Run `npm run build` first.");
  process.exit(1);
}

const { env } = loadReleaseEnv(root);
const secrets: { name: string; value: string }[] = [];
for (const name of SECRET_ENV_NAMES) {
  const v = env[name]?.trim();
  if (!v) continue;
  for (const part of secretParts(name, v)) {
    if (part.length >= 8) secrets.push({ name, value: part });
  }
}

const problems: string[] = [];
const rel = (p: string) => toPosix(relative(root, p));

// Files a browser can fetch.
const served = [
  ...walk(staticDir),
  ...walk(join(nextDir, "server", "app")).filter((p) => /\.(?:html|rsc|body|meta)$/.test(p)),
];

for (const file of served) {
  if (file.endsWith(".map")) {
    problems.push(`${rel(file)}: source map in the build output`);
    continue;
  }
  if (!/\.(?:js|mjs|css|html|rsc|body|meta|json|txt|svg)$/.test(file)) continue;
  const text = readText(file);
  for (const s of secrets) {
    if (text.includes(s.value)) problems.push(`${rel(file)}: contains the value of ${s.name}`);
  }
  for (const hit of findSecretPatterns(text)) {
    problems.push(`${rel(file)}: looks like a ${hit.name}`);
  }
  for (const name of SECRET_ENV_NAMES) {
    if (text.includes(name)) problems.push(`${rel(file)}: mentions the server secret ${name}`);
  }
  if (/\/\/# sourceMappingURL=(?!data:)/.test(text)) {
    problems.push(`${rel(file)}: points to a source map`);
  }
}

// The repository: actual values only (credential shapes are secretlint's job in CI).
let repoFiles = 0;
if (secrets.length > 0) {
  for (const file of repositoryTextFiles(root)) {
    repoFiles++;
    let text: string;
    try {
      text = readText(file);
    } catch {
      continue;
    }
    for (const s of secrets) {
      const i = text.indexOf(s.value);
      if (i !== -1)
        problems.push(`${rel(file)}:${lineAt(text, i)}: contains the value of ${s.name}`);
    }
  }
}

const unique = [...new Set(problems)];
if (unique.length > 0) {
  console.error(
    `\ncheck:bundle failed: ${unique.length} problem(s). Rotate any exposed secret (docs/DEPLOYMENT.md "Key rotation").\n` +
      unique.map((p) => `  - ${p}`).join("\n") +
      "\n",
  );
  process.exit(1);
}
console.log(
  `check:bundle passed: ${served.length} browser-served files and ${repoFiles} repository files checked against ${secrets.length} secret value(s) and the credential patterns.`,
);
