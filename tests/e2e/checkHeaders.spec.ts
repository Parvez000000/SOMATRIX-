/** Part 11: `npm run check:headers` passes against this build. */
import { execFileSync } from "node:child_process";

import { expect, test } from "./fixtures";

test("npm run check:headers passes", async ({ baseURL }, info) => {
  test.skip(info.project.name !== "desktop", "once per run");
  const out = execFileSync(process.execPath, ["scripts/check-headers.mjs", baseURL!], {
    encoding: "utf8",
  });
  expect(out).toContain("All header checks passed");
});
