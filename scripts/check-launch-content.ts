/**
 * npm run check:launch-content [-- --report]
 *
 * Part 12 launch-content gate. Runs automatically before `npm run build`
 * (prebuild). Fails when customer-facing content still holds placeholders
 * (NEEDS LEGAL REVIEW, NEEDS CLINICAL REVIEW, NEEDS CONFIRMATION, "Photo to
 * be added", lorem ipsum, "Sample Practitioner"), invented-looking
 * testimonials or statistics, or a forbidden term (wet cupping, hijama,
 * teleconsultation, video call, meeting link, online consultation).
 *
 * Bypassed (the list is still printed) only when APP_ENV is development or
 * staging AND ALLOW_PLACEHOLDER_CONTENT=true. `--report` prints the list and
 * never fails.
 *
 * Scans what ships to customers: src (pages, components, server copy and
 * settings defaults; tests and development-only pages excluded), the
 * database seed and /public. Content typed into the admin panel lives in the
 * database: check it by hand before launch (docs/DEPLOYMENT.md).
 */
import { join, relative } from "node:path";

import { readText, toPosix, walk } from "./release/files";
import {
  bypassAllowed,
  emptyPhotoSlots,
  formatFindings,
  scanText,
  type Finding,
} from "./release/launchContent";
import { loadReleaseEnv } from "./release/loadEnv";

const root = process.cwd();
const report = process.argv.includes("--report");

const sources = [
  ...walk(join(root, "src")).filter(
    (p) => /\.(?:tsx?|css)$/.test(p) && !/\.test\.tsx?$|\.dev\.tsx$/.test(p),
  ),
  join(root, "prisma", "seed.ts"),
  ...walk(join(root, "public")).filter((p) =>
    /\.(?:txt|html?|json|xml|svg|md|webmanifest)$/.test(p),
  ),
];

const findings: Finding[] = sources.flatMap((file) =>
  scanText(toPosix(relative(root, file)), readText(file)),
);
findings.push(...emptyPhotoSlots(root));

const { env } = loadReleaseEnv(root);
const appEnv = env.APP_ENV?.trim();
const bypass = bypassAllowed(appEnv, env.ALLOW_PLACEHOLDER_CONTENT);

if (findings.length === 0) {
  console.log(
    `check:launch-content passed: no placeholders or forbidden content in ${sources.length} files.`,
  );
  process.exit(0);
}

const summary = `${findings.length} item(s) to replace before launch:${formatFindings(findings)}\n`;
if (report) {
  console.log(`check:launch-content report: ${summary}`);
  process.exit(0);
}
if (bypass) {
  console.log(
    `check:launch-content BYPASSED (APP_ENV=${appEnv}, ALLOW_PLACEHOLDER_CONTENT=true). ${findings.length} item(s) remain; run with --report for the list.`,
  );
  process.exit(0);
}
console.error(
  `\ncheck:launch-content failed for APP_ENV=${appEnv ?? "(not set)"}. ${summary}\n` +
    "Replace these (docs/PLACEHOLDERS.md). Only development or staging builds may bypass this, with ALLOW_PLACEHOLDER_CONTENT=true.\n",
);
process.exit(1);
