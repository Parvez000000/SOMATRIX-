/**
 * Part 12: `npm run check:exposed` passes against this build (private files,
 * source maps, debug endpoints and staff areas). The build itself already
 * ran check:env, check:launch-content (prebuild) and check:bundle (postbuild).
 */
import { execFileSync } from "node:child_process";

import { expect, test } from "./fixtures";

test("npm run check:exposed passes", async ({ baseURL }, info) => {
  test.skip(info.project.name !== "desktop", "once per run");
  const out = execFileSync(process.execPath, ["scripts/check-exposed.mjs", baseURL!], {
    encoding: "utf8",
    // This e2e build is a development build, so /design-system exists here;
    // the CI release-checks job checks a staging build, where it must be 404.
    env: { ...process.env, APP_ENV: "development" },
  });
  expect(out).toContain("check:exposed passed");
});
