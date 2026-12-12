/**
 * CSV export helpers (Part 7, hardened in Part 10). Every CSV the app
 * produces goes through `toCsv`.
 *
 *  - Formula injection: a cell that a spreadsheet could run as a formula gets
 *    a leading apostrophe, so opening an export never executes anything. That
 *    is a cell starting with = + - @, a tab, CR or LF, or one of those after
 *    leading spaces, or the full-width forms (＝ ＋ － ＠) that some
 *    spreadsheets also accept.
 *  - Numbers are written as plain numbers (a negative amount stays numeric).
 *  - Every cell is quoted and inner quotes are doubled (RFC 4180), so a comma,
 *    quote or line break in text can never start a new cell or row.
 */
export const FORMULA_START = /^[\s\u3000]*[=+\-@\uff1d\uff0b\uff0d\uff20]|^[\t\r\n]/;

/** True when a spreadsheet might treat this text as a formula. */
export function looksLikeFormula(text: string): boolean {
  return FORMULA_START.test(text);
}

export function neutraliseCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  const text = String(value);
  return looksLikeFormula(text) ? `'${text}` : text;
}

function quote(cell: string): string {
  return `"${cell.replace(/"/g, '""')}"`;
}

/** Rows of cells to CSV text (CRLF line endings, as RFC 4180 asks). */
export function toCsv(
  header: readonly string[],
  rows: readonly (readonly (string | number | null)[])[],
): string {
  const line = (cells: readonly (string | number | null)[]) =>
    cells.map((c) => quote(neutraliseCell(c))).join(",");
  return [line(header), ...rows.map(line)].join("\r\n") + "\r\n";
}
