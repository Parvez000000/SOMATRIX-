/**
 * Launch-content rules (Part 12, `npm run check:launch-content`). Pure
 * functions; the CLI is scripts/check-launch-content.ts.
 *
 * Exemptions are explicit and greppable:
 *   - a line containing `launch-content-allow: <rule-id>`, or the line right
 *     below it, is skipped for that rule;
 *   - a file whose first 30 lines contain `launch-content-allow-file: <rule-id>`
 *     is skipped for that rule (for code whose job is to block a term, such
 *     as the wet cupping guard). Always give the reason next to it.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export type Rule = { id: string; label: string; re: RegExp };

export const RULES: readonly Rule[] = [
  {
    id: "marker",
    label: "Review marker",
    re: /NEEDS (?:LEGAL|CLINICAL) REVIEW|NEEDS CONFIRMATION/g,
  },
  { id: "photo-placeholder", label: "Photo placeholder", re: /Photo to be added/gi },
  { id: "lorem-ipsum", label: "Lorem ipsum", re: /lorem ipsum/gi },
  { id: "sample-practitioner", label: "Sample practitioner", re: /Sample Practitioner/g },
  {
    id: "forbidden-term",
    label: "Forbidden term",
    re: /wet[\s_\-‐-―]*cupping|hijama|tele-?consult|video[\s-]*calls?\b|meeting[\s-]*links?\b|online[\s-]*consultation/gi,
  },
  {
    id: "testimonial",
    label: "Testimonial or rating",
    re: /testimonial|★{2,}|\b[1-5](?:\.\d)?\s*(?:\/\s*5|out of 5|stars?)\b|five[- ]star|\brated\s+(?:\d|#1|number one)/gi,
  },
  {
    id: "statistic",
    label: "Statistic or claim",
    re: /\b\d[\d,.]*\s*(?:\+|k\+|lakh\+?|thousand\+?)\s*(?:happy\s+)?(?:patients|clients|customers|visits|families|sessions|users|people)\b|\b\d{1,3}(?:\.\d+)?\s*%\s*(?:of\s+)?(?:patients|clients|customers|satisfaction|success|recovery|improvement)|\bhappy (?:patients|clients|customers)\b|\b(?:award[- ]winning|#1|number one|best in (?:delhi|india|ncr))\b/gi,
  },
];

export type Finding = { rule: Rule; file: string; line: number; text: string };

/**
 * Blank out code comments (customers never see them), keeping line breaks
 * so line numbers stay right. `//` right after `:` or a quote is kept, so
 * URLs in strings survive. Directives are read from the original text.
 */
export function stripComments(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(
      /(^|[^:"'`\\])\/\/[^\n]*/g,
      (m, pre: string) => pre + " ".repeat(m.length - pre.length),
    );
}

function allowedForFile(head: string, ruleId: string): boolean {
  return new RegExp(`launch-content-allow-file:\\s*[\\w, -]*\\b${ruleId}\\b`).test(head);
}

/** Findings in one file's text. `file` is the display path. */
export function scanText(file: string, text: string): Finding[] {
  const original = text.split(/\r?\n/);
  const isCode = /\.(?:[cm]?[jt]sx?|css)$/.test(file);
  const lines = isCode ? stripComments(text).split(/\r?\n/) : original;
  const head = original.slice(0, 30).join("\n");
  const out: Finding[] = [];
  for (const rule of RULES) {
    if (allowedForFile(head, rule.id)) continue;
    lines.forEach((line, i) => {
      rule.re.lastIndex = 0;
      if (!rule.re.test(line)) return;
      const raw = original[i] ?? line;
      const prev = original[i - 1] ?? "";
      const allow = new RegExp(`launch-content-allow:\\s*[\\w, -]*\\b${rule.id}\\b`);
      if (allow.test(raw) || allow.test(prev)) return;
      out.push({ rule, file, line: i + 1, text: raw.trim().slice(0, 140) });
    });
  }
  return out;
}

/**
 * Photo slots still waiting for a real photo (`src: null` in
 * src/components/ui/photoSlots.ts), reported as "Photo to be added".
 */
export function photoSlotFindings(file: string, text: string): Finding[] {
  const rule = RULES.find((r) => r.id === "photo-placeholder")!;
  const out: Finding[] = [];
  let slot = "";
  text.split(/\r?\n/).forEach((line, i) => {
    const name = /^\s*"?([\w-]+)"?:\s*\{\s*$/.exec(line);
    if (name) slot = name[1]!;
    if (/^\s*src:\s*null\b/.test(line)) {
      out.push({ rule, file, line: i + 1, text: `Photo to be added: slot "${slot}" has no photo` });
    }
  });
  return out;
}

export function emptyPhotoSlots(root: string): Finding[] {
  const file = "src/components/ui/photoSlots.ts";
  const path = join(root, file);
  return existsSync(path) ? photoSlotFindings(file, readFileSync(path, "utf8")) : [];
}

/** May the gate be bypassed? Only in development or staging with the flag on. */
export function bypassAllowed(
  appEnv: string | undefined,
  allowPlaceholder: string | undefined,
): boolean {
  return (appEnv === "development" || appEnv === "staging") && allowPlaceholder?.trim() === "true";
}

/** A readable report grouped by rule. */
export function formatFindings(findings: Finding[]): string {
  const lines: string[] = [];
  for (const rule of RULES) {
    const mine = findings.filter((f) => f.rule.id === rule.id);
    if (mine.length === 0) continue;
    lines.push(`\n${rule.label} (${mine.length}):`);
    for (const f of mine) lines.push(`  ${f.file}:${f.line}  ${f.text}`);
  }
  return lines.join("\n");
}
