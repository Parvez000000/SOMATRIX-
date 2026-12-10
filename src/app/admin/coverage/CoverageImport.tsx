"use client";

/**
 * Two-step pin code import: choose a CSV file, see exactly what would change
 * (and every problem, by line), then confirm. The server re-validates the
 * whole file on confirm; nothing here is trusted.
 */
import { useActionState } from "react";

import { confirmImportAction, previewImportAction } from "./actions";
import { IMPORT_IDLE, type ImportState } from "./importState";

const ACTION_LABEL = {
  NEW: "New",
  UPDATE: "Update",
  REACTIVATE: "Reactivate",
  UNCHANGED: "No change",
} as const;

const BUTTON =
  "min-h-11 rounded-lg px-5 py-2 font-semibold focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#3E5849] disabled:opacity-70";

function Problem({ state }: { state: ImportState }) {
  if (state.status !== "error" || !state.message) return null;
  return (
    <div role="alert" className="mt-4 rounded-lg border border-[#9B2C2C] bg-[#FBE9E7] px-4 py-3 text-[#9B2C2C]">
      <p>
        <strong>Problem: </strong>
        {state.message}
      </p>
      {state.requestId ? <p className="mt-1 text-sm">Reference: {state.requestId}</p> : null}
    </div>
  );
}

export function CoverageImport() {
  const [previewState, previewAction, previewing] = useActionState(previewImportAction, IMPORT_IDLE);
  const [saveState, saveAction, saving] = useActionState(confirmImportAction, IMPORT_IDLE);
  const preview = previewState.status === "preview" ? previewState.preview : undefined;
  const saved = saveState.status === "done";

  return (
    <div>
      <form action={previewAction} className="mt-4 flex max-w-md flex-col gap-4">
        <div className="flex flex-col gap-1">
          <label htmlFor="coverage-file" className="font-semibold">
            CSV file
          </label>
          <p id="coverage-file-help" className="text-sm text-[#596459]">
            First row: pin_code,locality,city_or_district. Up to 2000 rows and 256 KB.
          </p>
          <input
            id="coverage-file"
            name="file"
            type="file"
            accept=".csv,text/csv"
            aria-describedby="coverage-file-help"
            className="min-h-11 rounded-lg border border-[#76806F] bg-[#FFFDF9] px-3 py-2"
          />
        </div>
        <div>
          <button type="submit" disabled={previewing} className={`${BUTTON} border border-[#A85A3C] bg-[#FFFDF9] text-[#8F4A30]`}>
            {previewing ? "Checking…" : "Check file"}
          </button>
        </div>
      </form>
      <Problem state={previewState} />

      {preview && !saved ? (
        <section aria-labelledby="preview-heading" className="mt-6">
          <h3 id="preview-heading" className="text-xl font-semibold">
            Preview
          </h3>
          <p className="mt-2">
            {preview.counts.NEW} new, {preview.counts.UPDATE} to update, {preview.counts.REACTIVATE} to
            reactivate, {preview.counts.UNCHANGED} unchanged.
          </p>
          {preview.errors.length > 0 ? (
            <div role="alert" className="mt-4 rounded-lg border border-[#9B2C2C] bg-[#FBE9E7] px-4 py-3 text-[#9B2C2C]">
              <p>
                <strong>Problem: </strong>
                {preview.errors.length} {preview.errors.length === 1 ? "row needs" : "rows need"} fixing. Nothing
                will be saved until the whole file is correct.
              </p>
              <ul className="mt-2 list-disc pl-6">
                {preview.errors.slice(0, 50).map((e) => (
                  <li key={`${e.line}-${e.message}`}>
                    {e.line > 0 ? `Line ${e.line}: ` : ""}
                    {e.message}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {preview.rows.some((r) => r.neutralised) ? (
            <p className="mt-4 rounded-lg bg-[#FFF3D6] px-4 py-3 text-[#7A5200]">
              <strong>Note: </strong>Some values start with = + - or @. They are saved as plain text with a
              leading apostrophe so a spreadsheet never runs them.
            </p>
          ) : null}
          <div className="mt-4 max-h-96 overflow-auto rounded-lg border border-[#DDD3C3] bg-[#FFFDF9]">
            <table className="w-full text-left">
              <caption className="sr-only">Rows in the file</caption>
              <thead>
                <tr className="border-b border-[#DDD3C3]">
                  <th scope="col" className="px-3 py-2">Line</th>
                  <th scope="col" className="px-3 py-2">Pin code</th>
                  <th scope="col" className="px-3 py-2">Locality</th>
                  <th scope="col" className="px-3 py-2">City or district</th>
                  <th scope="col" className="px-3 py-2">Change</th>
                </tr>
              </thead>
              <tbody>
                {preview.rows.slice(0, 500).map((r) => (
                  <tr key={r.pinCode} className="border-b border-[#DDD3C3] last:border-0">
                    <td className="px-3 py-2">{r.line}</td>
                    <td className="px-3 py-2">{r.pinCode}</td>
                    <td className="px-3 py-2">{r.locality}</td>
                    <td className="px-3 py-2">{r.district}</td>
                    <td className="px-3 py-2">{ACTION_LABEL[r.action]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {preview.canImport ? (
            <form action={saveAction} className="mt-4">
              <input type="hidden" name="csv" value={previewState.csv ?? ""} readOnly />
              <button type="submit" disabled={saving} className={`${BUTTON} bg-[#4D6B58] text-white hover:bg-[#3E5849]`}>
                {saving ? "Saving…" : `Save ${preview.rows.length} pin codes`}
              </button>
            </form>
          ) : null}
        </section>
      ) : null}
      <Problem state={saveState} />
      {saved ? (
        <p role="status" className="mt-4 rounded-lg bg-[#E3F1E3] px-4 py-3 text-[#2F6B3F]">
          {saveState.message}
        </p>
      ) : null}
    </div>
  );
}
