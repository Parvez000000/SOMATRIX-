/** Parses the tables in docs/API_INVENTORY.md (shared by unit and e2e tests). */

export interface RouteRow {
  method: string;
  path: string;
  access: string;
}
export interface ActionRow {
  name: string;
  file: string;
  access: string;
}
export interface PageRow {
  path: string;
  access: string;
  withoutSession: string;
}

function tableAfter(md: string, heading: string): string[][] {
  const start = md.indexOf(`## ${heading}`);
  if (start === -1) throw new Error(`No "${heading}" section in API_INVENTORY.md`);
  const rest = md.slice(start).split("\n").slice(1);
  const rows: string[][] = [];
  let inTable = false;
  for (const line of rest) {
    if (line.startsWith("## ")) break;
    if (!line.startsWith("|")) {
      if (inTable) break;
      continue;
    }
    inTable = true;
    rows.push(
      line
        .slice(1, -1)
        .split("|")
        .map((c) => c.trim()),
    );
  }
  // Drop the header and the --- separator.
  return rows.slice(2);
}

const code = (cell: string) => cell.replace(/`/g, "").replace(/\\_/g, "_").trim();
/** "ADMIN, PRACTITIONER (own)" -> "ADMIN, PRACTITIONER"; role lists sorted. */
const normaliseAccess = (cell: string) => {
  const plain = cell.replace(/\s*\(own\)/g, "").trim();
  return /^[A-Z, ]+$/.test(plain)
    ? plain
        .split(",")
        .map((r) => r.trim())
        .sort()
        .join(", ")
    : plain;
};

export function parseInventory(md: string) {
  const routes: RouteRow[] = tableAfter(md, "Route handlers").map((c) => ({
    method: c[0]!,
    path: code(c[1]!),
    access: normaliseAccess(c[2]!),
  }));
  const actions: ActionRow[] = tableAfter(md, "Server actions").map((c) => ({
    name: code(c[0]!),
    file: code(c[1]!),
    access: normaliseAccess(c[2]!),
  }));
  const pages: PageRow[] = tableAfter(md, "Protected pages").map((c) => ({
    path: code(c[0]!),
    access: normaliseAccess(c[1]!),
    withoutSession: c[2]!,
  }));
  return { routes, actions, pages };
}
