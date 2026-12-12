/**
 * Part 11: walks docs/API_INVENTORY.md against the running build. Every
 * non-public route handler, server action and protected page must refuse
 * a caller without a session, and a caller with the wrong role, with 401,
 * 403 or 404 (pages without a session may redirect to /login instead, as the
 * inventory says). Nothing here creates real data except throwaway test
 * accounts and sessions in the e2e database.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import pg from "pg";

import { e2eUrls } from "../../scripts/e2e/db.mjs";

import { type APIRequestContext, expect, test } from "./fixtures";
import { parseInventory } from "./inventory";

const ROOT = process.cwd();
const inventory = parseInventory(readFileSync(join(ROOT, "docs", "API_INVENTORY.md"), "utf8"));
const admin =
  process.env.TEST_ADMIN_DATABASE_URL ?? "postgresql://postgres@localhost:5432/postgres";
const COOKIE = "__Host-somatrix_session";
const REFUSED = [401, 403, 404];
const ROLES = ["CUSTOMER", "PRACTITIONER", "REPRESENTATIVE", "ADMIN"] as const;
type Role = (typeof ROLES)[number];

async function sql<T = unknown>(text: string, params: unknown[] = []): Promise<T[]> {
  const client = new pg.Client({ connectionString: e2eUrls(admin).migrator });
  await client.connect();
  try {
    return (await client.query(text, params)).rows as T[];
  } finally {
    await client.end();
  }
}

/** A fully signed-in session for a throwaway account with this role. */
async function sessionFor(role: Role): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  const staff = role !== "CUSTOMER";
  const [u] = await sql<{ id: string }>(
    `INSERT INTO "User" (id, email, name, role, status, "emailVerifiedAt", "totpEnabledAt", "updatedAt")
     VALUES (gen_random_uuid(), $1, 'Inventory Test', $2, 'ACTIVE', now(), $3, now()) RETURNING id`,
    [`e2e-inv-${randomUUID()}@example.test`, role, staff ? new Date() : null],
  );
  await sql(
    `INSERT INTO "Session" (id, "userId", "tokenHash", role, "expiresAt", "idleExpiresAt", "mfaPassedAt")
     VALUES (gen_random_uuid(), $1, $2, $3, now() + interval '1 hour', now() + interval '1 hour', $4)`,
    [u!.id, createHash("sha256").update(token).digest("hex"), role, staff ? new Date() : null],
  );
  return token;
}

const someUuid = () => randomUUID();
const fill = (path: string) => path.replace(/\[index\]/g, "0").replace(/\[[^\]]+\]/g, someUuid);
/** Part 14: every role outside the row's access list, not only the first (REPRESENTATIVE vs ADMIN-only rows). */
const wrongRolesFor = (access: string): Role[] =>
  ROLES.filter((r) => !access.split(", ").includes(r));
const isRoleList = (access: string) => /^[A-Z]+(, [A-Z]+)*$/.test(access);

/** Server action id -> name and the page paths that host it, from the build's manifest. */
function actionHosts(): Map<string, { id: string; paths: string[] }> {
  const manifest = JSON.parse(
    readFileSync(join(ROOT, ".next", "server", "server-reference-manifest.json"), "utf8"),
  ) as { node: Record<string, { exportedName: string; workers: Record<string, unknown> }> };
  const out = new Map<string, { id: string; paths: string[] }>();
  for (const [id, entry] of Object.entries(manifest.node)) {
    const paths = Object.keys(entry.workers).map((w) =>
      fill(
        "/" +
          w
            .replace(/^app\//, "")
            .replace(/\/?page$/, "")
            .split("/")
            .filter((s) => s && !/^\(.*\)$/.test(s))
            .join("/"),
      ),
    );
    out.set(entry.exportedName, { id, paths });
  }
  return out;
}

async function callAction(
  request: APIRequestContext,
  baseURL: string,
  path: string,
  id: string,
  token?: string,
) {
  return request.post(path, {
    headers: {
      "Next-Action": id,
      Origin: baseURL,
      "Content-Type": "text/plain;charset=UTF-8",
      ...(token ? { Cookie: `${COOKIE}=${token}` } : {}),
    },
    data: JSON.stringify([{ status: "idle" }, {}]),
    maxRedirects: 0,
  });
}

test.describe("API inventory walk", () => {
  // One project is enough: this checks the server, not the layout.
  test.skip(({ viewport }) => (viewport?.width ?? 0) < 1000, "desktop project only");

  const sessions = new Map<Role, string>();
  test.beforeAll(async () => {
    for (const role of ROLES) sessions.set(role, await sessionFor(role));
  });

  test("route handlers refuse callers without the right session", async ({ request }) => {
    for (const r of inventory.routes.filter((x) => x.access !== "public")) {
      const path = fill(r.path);
      const send = (headers: Record<string, string> = {}) =>
        r.method === "GET"
          ? request.get(path, { headers, maxRedirects: 0 })
          : request.post(path, { headers, maxRedirects: 0 });

      const anonymous = await send();
      expect(REFUSED, `${r.method} ${r.path} without a session`).toContain(anonymous.status());

      if (r.access === "cron") {
        const wrong = await send({ Authorization: `Bearer ${"x".repeat(48)}` });
        expect(wrong.status(), `${r.path} with a wrong CRON_SECRET`).toBe(404);
      }
      const roles: Role[] = isRoleList(r.access) ? wrongRolesFor(r.access) : ["ADMIN"];
      for (const role of roles) {
        const res = await send({ Cookie: `${COOKIE}=${sessions.get(role)}` });
        expect(REFUSED, `${r.method} ${r.path} as ${role}`).toContain(res.status());
      }
    }
  });

  test("server actions refuse callers without the right session", async ({ request, baseURL }) => {
    const hosts = actionHosts();
    for (const a of inventory.actions.filter((x) => x.access !== "public")) {
      const host = hosts.get(a.name);
      expect(host, `${a.name} is in the build`).toBeTruthy();
      const path = host!.paths[0]!;
      const anonymous = await callAction(request, baseURL!, path, host!.id);
      expect(REFUSED, `${a.name} without a session (${path})`).toContain(anonymous.status());
      if (isRoleList(a.access)) {
        for (const role of wrongRolesFor(a.access)) {
          for (const p of host!.paths) {
            const res = await callAction(request, baseURL!, p, host!.id, sessions.get(role));
            expect(REFUSED, `${a.name} as ${role} (${p})`).toContain(res.status());
          }
        }
      }
    }
  });

  test("an unknown or forged server action id is refused", async ({ request, baseURL }) => {
    for (const id of ["0".repeat(42), "not-an-action"]) {
      const res = await callAction(request, baseURL!, "/", id, sessions.get("ADMIN"));
      expect(res.status()).toBe(404);
    }
  });

  test("protected pages refuse callers without the right session", async ({ request }) => {
    for (const p of inventory.pages) {
      const path = fill(p.path);
      const anonymous = await request.get(path, {
        headers: { Accept: "text/html" },
        maxRedirects: 0,
      });
      if (p.withoutSession === "404") {
        expect(anonymous.status(), `${p.path} without a session`).toBe(404);
      } else {
        expect(anonymous.status(), `${p.path} without a session`).toBe(303);
        expect(anonymous.headers()["location"]).toMatch(/^\/login\?next=/);
      }
      if (isRoleList(p.access)) {
        for (const role of wrongRolesFor(p.access)) {
          const res = await request.get(path, {
            headers: { Cookie: `${COOKIE}=${sessions.get(role)}` },
            maxRedirects: 0,
          });
          expect(res.status(), `${p.path} as ${role}`).toBe(404);
        }
      }
    }
  });
});
