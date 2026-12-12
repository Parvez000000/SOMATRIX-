#!/usr/bin/env node
/**
 * Secret scan for the pre-commit hook (run by lint-staged with the staged
 * file list as arguments).
 *
 * Uses gitleaks on the staged changes when it is installed, otherwise
 * secretlint on the staged files. Exits non-zero if anything is found.
 * Findings are masked so the secret is not echoed back to the terminal.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const files = process.argv.slice(2).filter((f) => existsSync(f));

function run(cmd, args) {
  const result = spawnSync(cmd, args, { stdio: "inherit", shell: false });
  if (result.error) return { ok: false, missing: result.error.code === "ENOENT" };
  return { ok: result.status === 0, missing: false };
}

const hasGitleaks = spawnSync("gitleaks", ["version"], { stdio: "ignore" }).status === 0;

if (hasGitleaks) {
  console.log("[secret-scan] gitleaks: scanning staged changes");
  const { ok } = run("gitleaks", ["git", "--pre-commit", "--staged", "--redact", "--no-banner"]);
  if (!ok) {
    console.error("[secret-scan] Possible secret found. Commit blocked. Remove it and try again.");
    process.exit(1);
  }
  process.exit(0);
}

if (files.length === 0) process.exit(0);

console.log(`[secret-scan] gitleaks not installed; secretlint: scanning ${files.length} file(s)`);
// Run secretlint's own script with this Node binary. Spawning `npx.cmd` with
// shell:false fails on Windows (Node refuses to run .cmd files without a
// shell, EINVAL), and a shell would re-parse the file names. Part 14.
const secretlintBin = fileURLToPath(
  new URL("../node_modules/secretlint/bin/secretlint.js", import.meta.url),
);
if (!existsSync(secretlintBin)) {
  console.error("[secret-scan] secretlint is not installed. Run npm ci, then commit again.");
  process.exit(1);
}
const { ok } = run(process.execPath, [secretlintBin, "--maskSecrets", "--", ...files]);
if (!ok) {
  console.error("[secret-scan] Possible secret found. Commit blocked. Remove it and try again.");
  process.exit(1);
}
