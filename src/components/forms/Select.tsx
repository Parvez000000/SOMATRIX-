"use client";

import { useContext, useId } from "react";

import { FormStateContext } from "./Form";

/** A labelled select. Errors for it show in the form's alert summary. */
export function Select({
  name,
  label,
  options,
  defaultValue,
}: {
  name: string;
  label: string;
  options: readonly { value: string; label: string }[];
  defaultValue?: string;
}) {
  const id = useId();
  const echoed = useContext(FormStateContext).values?.[name];
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="font-semibold">
        {label}
      </label>
      <select
        id={id}
        name={name}
        defaultValue={echoed ?? defaultValue}
        className="min-h-11 rounded-lg border border-[#76806F] bg-[#FFFDF9] px-3 py-2 focus-visible:outline-3 focus-visible:outline-[#3E5849]"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}
