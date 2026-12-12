"use client";

/** A copy-ready message. Staff send it by hand and then log it as sent. */
import { useId, useState } from "react";

export function CopyMessage({ text, label }: { text: string; label: string }) {
  const id = useId();
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="font-semibold">
        {label}
      </label>
      <textarea
        id={id}
        readOnly
        value={text}
        rows={Math.min(22, text.split("\n").length + 4)}
        className="rounded-md border border-field-border bg-paper px-3 py-2 text-base"
      />
      <div className="flex items-center gap-3">
        <button
          type="button"
          className="min-h-11 rounded-md border border-clay-600 bg-paper px-4 py-2 font-semibold text-clay-700 hover:bg-clay-100"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(text);
              setCopied(true);
            } catch {
              setCopied(false);
            }
          }}
        >
          Copy text
        </button>
        <span role="status" className="text-success">
          {copied ? "Copied." : ""}
        </span>
      </div>
    </div>
  );
}
