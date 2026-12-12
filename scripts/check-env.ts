/**
 * npm run check:env [-- --compare-with <file>] [-- --fingerprints] [-- --template-only]
 *
 * Part 12 environment audit. Runs automatically before `npm run build`
 * (prebuild) and in CI. Prints variable names and rules only, never values.
 *
 * 1. .env.example against src/lib/env.ts: every variable the app reads is
 *    documented, nothing stale is documented, every variable is classified
 *    as secret or not, and no NEXT_PUBLIC_ variable looks like a secret.
 * 2. When APP_ENV is set (real environment or .env files, loaded the way
 *    `next build` does): the app's own schema, plus weak, placeholder and
 *    empty values, Cloudflare test keys outside development, secrets reused
 *    between variables, and ALLOW_PLACEHOLDER_CONTENT in production.
 * 3. In staging and production: no secret may equal a value committed in
 *    the repository (examples, test fixtures), a value in the file given with
 *    --compare-with, or a fingerprint listed in SECRET_FINGERPRINTS_OTHER_ENVS.
 *
 * --fingerprints prints one-way fingerprints of this environment's secrets
 * (safe to copy into another stage's SECRET_FINGERPRINTS_OTHER_ENVS).
 */
import { join } from "node:path";

import {
  auditRuntime,
  auditTemplate,
  otherStageSecretValues,
  parseFingerprints,
  secretFingerprints,
} from "./release/envAudit";
import { readText, repositoryTextFiles } from "./release/files";
import { loadReleaseEnv, readEnvFile } from "./release/loadEnv";

const args = process.argv.slice(2);
const root = process.cwd();

function flagValues(flag: string): string[] {
  const out: string[] = [];
  args.forEach((a, i) => {
    if (a === flag && args[i + 1]) out.push(args[i + 1]!);
  });
  return out;
}

const problems: string[] = [];
const notes: string[] = [];

problems.push(...auditTemplate(readText(join(root, ".env.example"))));

const { env, files } = loadReleaseEnv(root);

if (args.includes("--fingerprints")) {
  if (!env.APP_ENV) {
    console.error("check:env: APP_ENV is not set; nothing to fingerprint.");
    process.exit(1);
  }
  const all = secretFingerprints(env).flatMap((s) => s.fingerprints);
  console.log(`Secret fingerprints for APP_ENV=${env.APP_ENV} (one-way; safe to copy):`);
  console.log([...new Set(all)].join(","));
  process.exit(0);
}

const appEnv = env.APP_ENV?.trim();
if (!appEnv || args.includes("--template-only")) {
  notes.push(
    "APP_ENV is not set, so only .env.example was checked (set the real variables to audit them)",
  );
} else {
  let corpus: string | null = null;
  const committed = (value: string) => {
    corpus ??= repositoryTextFiles(root)
      .map((f) => {
        try {
          return readText(f);
        } catch {
          return "";
        }
      })
      .join("\n");
    return corpus.includes(value);
  };
  const other = new Set<string>();
  for (const file of flagValues("--compare-with")) {
    const parsed = readEnvFile(file);
    if (!parsed) {
      problems.push(`--compare-with file not found: ${file}`);
      continue;
    }
    for (const v of otherStageSecretValues(parsed)) other.add(v);
  }
  // A local development file next to a production build is compared too.
  if (appEnv !== "development") {
    for (const name of [".env.development", ".env.development.local"]) {
      const parsed = readEnvFile(join(root, name));
      if (parsed) for (const v of otherStageSecretValues(parsed)) other.add(v);
    }
  }
  const result = auditRuntime(env, {
    committedValues: committed,
    otherStageValues: other,
    otherStageFingerprints: parseFingerprints(env.SECRET_FINGERPRINTS_OTHER_ENVS),
  });
  problems.push(...result.problems);
  notes.push(...result.notes);
}

const where = files.length > 0 ? ` (files: ${files.join(", ")})` : "";
for (const n of notes) console.log(`check:env note: ${n}`);
if (problems.length > 0) {
  console.error(
    `\ncheck:env failed for APP_ENV=${appEnv ?? "(not set)"}${where}. Fix these (see .env.example and docs/DEPLOYMENT.md):\n` +
      problems.map((p) => `  - ${p}`).join("\n") +
      "\n",
  );
  process.exit(1);
}
console.log(`check:env passed for APP_ENV=${appEnv ?? "(not set)"}${where}.`);
