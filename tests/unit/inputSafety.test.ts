/**
 * Part 10: static checks that keep input safety from regressing.
 *  - Every route handler that changes state passes the route CSRF check
 *    (or, for cron jobs, CRON_SECRET). GET handlers are listed with why they
 *    are read-only, so adding one needs a conscious review.
 *  - Every server action file checks the origin (directly or via runFormAction).
 *  - The ESLint configuration really blocks dangerouslySetInnerHTML, eval,
 *    new Function and script URLs.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const REPO = join(__dirname, "..", "..");
const APP = join(REPO, "src", "app");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

const routes = files(APP).filter((f) => /[/\\]route\.ts$/.test(f));
const rel = (f: string) => relative(REPO, f).replace(/\\/g, "/");

/** GET handlers and why they do not change state (an audit-log row for a read is not a state change). */
const READ_ONLY_GET: Record<string, string> = {
  "src/app/admin/reconciliation/export/route.ts": "CSV download; writes only an audit row",
  "src/app/account/privacy/export/route.ts": "own-data JSON download; writes only an audit row",
  "src/app/account/requests/[id]/receipt/pdf/route.ts": "receipt PDF; read only",
  "src/app/(public)/track/receipt/pdf/route.ts": "receipt PDF for a tracking grant; read only",
  "src/app/api/files/photo/[practitionerId]/route.ts":
    "photo via a short-lived signed link; audit row only",
  "src/app/api/files/credential/[credentialId]/[index]/route.ts":
    "admin document view; audit row only",
};

describe("route handlers", () => {
  it("every GET handler is a known read-only one", () => {
    const gets = routes.filter((f) => /export async function GET\b/.test(readFileSync(f, "utf8")));
    expect(gets.map(rel).sort()).toEqual(Object.keys(READ_ONLY_GET).sort());
    for (const f of gets) {
      const s = readFileSync(f, "utf8");
      // A GET handler never calls create/update/delete style functions or sets cookies.
      expect(s, rel(f)).not.toMatch(/cookies\(\)\.set|\.(create|update|upsert|delete)\w*\(/);
    }
  });

  it("every state-changing handler checks CSRF or the cron secret", () => {
    for (const f of routes) {
      const s = readFileSync(f, "utf8");
      if (!/export async function (POST|PUT|PATCH|DELETE)\b/.test(s)) continue;
      const cron = rel(f).startsWith("src/app/api/cron/");
      if (cron) expect(s, rel(f)).toMatch(/cronAuthorized\(/);
      else expect(s, rel(f)).toMatch(/assertTrustedRouteRequest\(request\)/);
    }
  });
});

describe("server actions", () => {
  it("every action file checks the origin", () => {
    const actionFiles = files(APP).filter((f) =>
      /^\s*"use server";/m.test(readFileSync(f, "utf8")),
    );
    expect(actionFiles.length).toBeGreaterThan(10);
    for (const f of actionFiles) {
      const s = readFileSync(f, "utf8");
      const bodies = s.split(/export async function /).slice(1);
      for (const body of bodies) {
        const name = body.slice(0, body.indexOf("("));
        expect(/assertSameOrigin\(\)|runFormAction\(/.test(body), `${rel(f)} ${name}`).toBe(true);
      }
    }
  });
});

describe("lint blocks XSS sinks", () => {
  const eslint = new ESLint({ cwd: REPO });
  const lint = async (code: string, file = "src/app/x/page.tsx") => {
    const [r] = await eslint.lintText(code, { filePath: join(REPO, file) });
    return r!.messages.filter((m) => m.severity === 2).map((m) => m.ruleId ?? m.message);
  };

  it.each([
    [
      'export const A = () => <div dangerouslySetInnerHTML={{ __html: "x" }} />;',
      "dangerouslySetInnerHTML",
    ],
    ["export const f = (s: string) => eval(s);", "eval"],
    ['export const f = () => new Function("return 1");', "new Function"],
    ['export const f = () => setTimeout("alert(1)", 1);', "string timer"],
    ['export const A = () => <a href="javascript:alert(1)">x</a>;', "javascript: href"],
    ["export const f = (e: HTMLElement, s: string) => { e.innerHTML = s; };", "innerHTML"],
  ])(
    "refuses %s (%s)",
    async (code) => {
      expect((await lint(code)).length).toBeGreaterThan(0);
    },
    30_000,
  );

  it("allows ordinary JSX text", async () => {
    expect(await lint("export const A = ({ t }: { t: string }) => <p>{t}</p>;")).toEqual([]);
  }, 30_000);

  it("no source file uses dangerouslySetInnerHTML", () => {
    const src = files(join(REPO, "src")).filter(
      (f) => /\.(ts|tsx)$/.test(f) && !f.includes("generated"),
    );
    for (const f of src) {
      if (f.endsWith(".test.ts")) continue;
      expect(readFileSync(f, "utf8"), rel(f)).not.toMatch(/dangerouslySetInnerHTML\s*=|__html/);
    }
  });
});
