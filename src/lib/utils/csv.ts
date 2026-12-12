/**
 * CSV export helpers. Cells that a spreadsheet would run as a formula (they
 * start with =, +, -, @, a tab or a carriage return) get a leading
 * apostrophe, so opening an export can never execute anything (CSV
 * injection). Every cell is quoted.
 */
const FORMULA_START = /^[=+\-@\t\r]/;

export function neutraliseCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  const text = String(value);
  return FORMULA_START.test(text) ? `'${text}` : text;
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
