/**
 * Coverage CSV parsing and validation (Part 5). Pure, so it is unit tested.
 *
 * Expected columns, in this order, with a header row:
 *   pin_code,locality,city_or_district
 *
 * Rules:
 *  - at most MAX_BYTES of text and MAX_ROWS data rows;
 *  - pin code: 6 digits, first digit not 0; no duplicates in the file;
 *  - locality and city/district: 1 to 80 characters after trimming, no
 *    control characters or angle brackets;
 *  - quoted fields follow RFC 4180 ("" inside quotes is one quote).
 *
 * Nothing in the file is ever evaluated. A cell that a spreadsheet would treat
 * as a formula (starting with = + - @, a tab or a carriage return) is stored
 * as inert text with a leading apostrophe, so it stays inert if the list is
 * ever exported and opened in a spreadsheet.
 */
import { looksLikeFormula } from "@/lib/utils/csv";
import { sanitizeText } from "@/lib/validation/text";

export const MAX_BYTES = 256 * 1024;
export const MAX_ROWS = 2000;
export const MAX_TEXT = 80;
export const HEADER = ["pin_code", "locality", "city_or_district"] as const;

const PIN = /^[1-9]\d{5}$/;
// Control characters (tabs and newlines are not allowed inside a value either), C1 controls,
// bidi overrides and isolates, zero-width characters, and < >.
const UNSAFE = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\u200b\ufeff<>]/;

export interface CoverageRow extends CoverageEntry {
  /** 1-based line number in the file. */
  line: number;
}

export interface RowError {
  /** 1-based line number, or 0 for the whole file. */
  line: number;
  message: string;
}

export interface ParsedCoverage {
  rows: CoverageRow[];
  errors: RowError[];
}

/** Make a cell inert for spreadsheets. Returns the text and whether it changed. */
export function neutraliseFormula(value: string): { text: string; changed: boolean } {
  return looksLikeFormula(value) ? { text: `'${value}`, changed: true } : { text: value, changed: false };
}

/**
 * Split CSV text into records of raw fields. Returns null on an unterminated
 * quote. Line numbers count physical lines where each record starts.
 */
export function splitCsv(text: string): { line: number; fields: string[] }[] | null {
  const records: { line: number; fields: string[] }[] = [];
  let field = "";
  let fields: string[] = [];
  let inQuotes = false;
  let line = 1;
  let recordLine = 1;
  let fieldStarted = false;

  const endRecord = () => {
    fields.push(field);
    records.push({ line: recordLine, fields });
    fields = [];
    field = "";
    fieldStarted = false;
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        if (ch === "\n") line++;
        field += ch;
      }
      continue;
    }
    if (ch === '"' && !fieldStarted) {
      inQuotes = true;
      fieldStarted = true;
    } else if (ch === ",") {
      fields.push(field);
      field = "";
      fieldStarted = false;
    } else if (ch === "\r" && text[i + 1] === "\n") {
      // handled by the \n
    } else if (ch === "\n" || ch === "\r") {
      endRecord();
      line++;
      recordLine = line;
    } else {
      field += ch;
      fieldStarted = true;
    }
  }
  if (inQuotes) return null;
  if (field !== "" || fields.length > 0) endRecord();
  return records;
}

function validateText(raw: string, label: string): { value?: string; error?: string } {
  if (raw.length > MAX_TEXT * 4) return { error: `${label} is longer than ${MAX_TEXT} characters.` };
  // Refuse (rather than silently strip) anything unusual in an admin's file, so they can fix it.
  if (UNSAFE.test(raw)) return { error: `${label} has characters that are not allowed.` };
  const value = sanitizeText(raw);
  if (value.length === 0) return { error: `${label} is empty.` };
  if (value.length > MAX_TEXT) return { error: `${label} is longer than ${MAX_TEXT} characters.` };
  return { value };
}

export interface CoverageEntry {
  pinCode: string;
  locality: string;
  district: string;
  neutralised: boolean;
}

/** One pin code entry (used by the CSV import and by "add a pin code"). */
export function validateCoverageEntry(
  rawPin: string,
  rawLocality: string,
  rawDistrict: string,
): { entry?: CoverageEntry; problems: string[] } {
  const problems: string[] = [];
  const pinCode = String(rawPin).trim();
  if (!PIN.test(pinCode)) problems.push("Pin code must be 6 digits and not start with 0.");
  const locality = validateText(String(rawLocality), "Locality");
  const district = validateText(String(rawDistrict), "City or district");
  if (locality.error) problems.push(locality.error);
  if (district.error) problems.push(district.error);
  const loc = locality.value ? neutraliseFormula(locality.value) : null;
  const dis = district.value ? neutraliseFormula(district.value) : null;
  if ((loc && loc.text.length > MAX_TEXT) || (dis && dis.text.length > MAX_TEXT)) {
    problems.push(`A value starting with = + - or @ must be under ${MAX_TEXT} characters.`);
  }
  if (problems.length > 0 || !loc || !dis) return { problems };
  return {
    problems,
    entry: { pinCode, locality: loc.text, district: dis.text, neutralised: loc.changed || dis.changed },
  };
}

/** Parse and validate a coverage CSV. Valid rows and every problem found. */
export function parseCoverageCsv(input: string): ParsedCoverage {
  if (typeof input !== "string") return { rows: [], errors: [{ line: 0, message: "No file." }] };
  if (Buffer.byteLength(input, "utf8") > MAX_BYTES) {
    return {
      rows: [],
      errors: [{ line: 0, message: `The file is larger than ${MAX_BYTES / 1024} KB.` }],
    };
  }
  const text = input.replace(/^﻿/, "");
  const records = splitCsv(text);
  if (!records) {
    return { rows: [], errors: [{ line: 0, message: "A quoted value is not closed." }] };
  }
  const nonBlank = records.filter((r) => !(r.fields.length === 1 && r.fields[0]!.trim() === ""));
  if (nonBlank.length === 0) return { rows: [], errors: [{ line: 0, message: "The file is empty." }] };

  const [header, ...data] = nonBlank;
  const headerCells = header!.fields.map((f) => f.trim().toLowerCase());
  if (headerCells.length !== HEADER.length || HEADER.some((h, i) => headerCells[i] !== h)) {
    return {
      rows: [],
      errors: [{ line: header!.line, message: `The first row must be: ${HEADER.join(",")}` }],
    };
  }
  if (data.length === 0) return { rows: [], errors: [{ line: 0, message: "The file has no rows." }] };
  if (data.length > MAX_ROWS) {
    return {
      rows: [],
      errors: [{ line: 0, message: `The file has more than ${MAX_ROWS} rows. Split it up.` }],
    };
  }

  const rows: CoverageRow[] = [];
  const errors: RowError[] = [];
  const seen = new Map<string, number>();
  for (const rec of data) {
    if (rec.fields.length !== HEADER.length) {
      errors.push({ line: rec.line, message: `Expected ${HEADER.length} values.` });
      continue;
    }
    const [rawPin, rawLocality, rawDistrict] = rec.fields as [string, string, string];
    const checked = validateCoverageEntry(rawPin, rawLocality, rawDistrict);
    const problems = [...checked.problems];
    if (checked.entry) {
      const first = seen.get(checked.entry.pinCode);
      if (first !== undefined) {
        problems.push(`Pin code ${checked.entry.pinCode} is repeated (first on line ${first}).`);
      } else {
        seen.set(checked.entry.pinCode, rec.line);
      }
    }
    if (problems.length > 0 || !checked.entry) {
      errors.push({ line: rec.line, message: problems.join(" ") });
      continue;
    }
    rows.push({ line: rec.line, ...checked.entry });
  }
  return { rows, errors };
}
