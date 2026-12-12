/**
 * A small, dependency-free PDF writer for simple text documents (Part 9
 * receipts). It uses only the standard Helvetica fonts that every PDF reader
 * has, so nothing is embedded or fetched. Text is limited to printable
 * Windows-1252 characters; anything else is replaced, so no input can break
 * out of a PDF string. Pure, so it is unit tested.
 */

export interface PdfLine {
  text: string;
  /** Font size in points. Default 11. */
  size?: number;
  bold?: boolean;
  /** Extra space above the line, in points. */
  gapBefore?: number;
  /** Text colour as RGB 0..1. Default the site's ink colour. */
  color?: readonly [number, number, number];
}

export interface PdfDocument {
  title: string;
  lines: PdfLine[];
}

const PAGE_WIDTH = 595.28; // A4
const PAGE_HEIGHT = 841.89;
const MARGIN = 56;
const INK: readonly [number, number, number] = [0.18, 0.216, 0.196]; // #2E3732

/** Characters allowed in a PDF string here: printable ASCII plus a few Latin-1 letters. */
export function toPdfSafeText(input: string): string {
  return input
    .normalize("NFKC")
    .replace(/₹/g, "Rs.")
    .replace(/[   ]/g, " ")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/[^\x20-\x7eÀ-ÿ]/g, "?");
}

/** Escapes a safe string for a PDF literal string (backslash and parentheses). */
function escapePdfString(text: string): string {
  return text.replace(/[\\()]/g, (c) => `\\${c}`);
}

/** Splits text into lines that fit the width, using an average Helvetica glyph width. */
export function wrapText(text: string, size: number, width = PAGE_WIDTH - 2 * MARGIN): string[] {
  const maxChars = Math.max(10, Math.floor(width / (size * 0.52)));
  const out: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      if (word.length > maxChars) {
        if (line) out.push(line);
        for (let i = 0; i < word.length; i += maxChars) out.push(word.slice(i, i + maxChars));
        line = "";
        continue;
      }
      const next = line ? `${line} ${word}` : word;
      if (next.length > maxChars) {
        out.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    out.push(line);
  }
  return out;
}

function num(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

/** Lays the lines out on A4 pages and returns the content stream of each page. */
function layout(lines: PdfLine[]): string[] {
  const pages: string[][] = [[]];
  let y = PAGE_HEIGHT - MARGIN;
  for (const line of lines) {
    const size = line.size ?? 11;
    const leading = size * 1.45;
    y -= line.gapBefore ?? 0;
    for (const part of wrapText(line.text, size).map(toPdfSafeText)) {
      if (y - leading < MARGIN) {
        pages.push([]);
        y = PAGE_HEIGHT - MARGIN;
      }
      y -= leading;
      const [r, g, b] = line.color ?? INK;
      pages[pages.length - 1]!.push(
        `BT /${line.bold ? "F2" : "F1"} ${num(size)} Tf ${num(r)} ${num(g)} ${num(b)} rg ${num(MARGIN)} ${num(y)} Td (${escapePdfString(part)}) Tj ET`,
      );
    }
  }
  return pages.map((ops) => ops.join("\n"));
}

/** Builds the whole PDF file. Output is deterministic for the same input. */
export function renderTextPdf(doc: PdfDocument): Uint8Array {
  const streams = layout(doc.lines);
  const objects: string[] = [];
  // 1 catalog, 2 pages, 3 regular font, 4 bold font, 5 info, then page + content pairs.
  const pageIds = streams.map((_, i) => 6 + i * 2);
  objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`;
  objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
  objects[4] =
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";
  objects[5] = `<< /Title (${escapePdfString(toPdfSafeText(doc.title))}) /Producer (SOMATRIX) >>`;
  streams.forEach((content, i) => {
    const pageId = pageIds[i]!;
    objects[pageId] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(PAGE_WIDTH)} ${num(PAGE_HEIGHT)}] ` +
      `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${pageId + 1} 0 R >>`;
    objects[pageId + 1] =
      `<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}\nendstream`;
  });

  let out = "%PDF-1.4\n%âãÏÓ\n";
  const offsets: number[] = [];
  for (let id = 1; id < objects.length; id++) {
    offsets[id] = Buffer.byteLength(out, "latin1");
    out += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xrefAt = Buffer.byteLength(out, "latin1");
  out += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id++) {
    out += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  }
  out += `trailer\n<< /Size ${objects.length} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(out, "latin1"));
}
