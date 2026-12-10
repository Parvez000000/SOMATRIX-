/**
 * Form fields. The label always sits above the field (never a placeholder as
 * the label), helper text comes before the input, and an error is announced
 * with an icon and the word "Error", so it never relies on colour alone.
 */
import type {
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from "react";

import { cx } from "./cx";
import { Icon } from "./Icon";

export interface FieldProps {
  id: string;
  label: ReactNode;
  helper?: ReactNode;
  error?: string | string[];
  optional?: boolean;
  className?: string;
  children: ReactNode;
}

export function fieldDescribedBy(
  id: string,
  helper?: unknown,
  error?: unknown,
): string | undefined {
  const ids = [helper ? `${id}-help` : null, hasError(error) ? `${id}-error` : null].filter(
    Boolean,
  );
  return ids.length ? ids.join(" ") : undefined;
}

function hasError(error: unknown): boolean {
  return Array.isArray(error) ? error.length > 0 : Boolean(error);
}

export function Field({ id, label, helper, error, optional, className, children }: FieldProps) {
  const messages = Array.isArray(error) ? error : error ? [error] : [];
  return (
    <div className={cx("flex flex-col gap-1.5", className)}>
      <label htmlFor={id} className="font-bold text-ink">
        {label}
        {optional ? <span className="font-normal text-muted"> (optional)</span> : null}
      </label>
      {helper ? (
        <p id={`${id}-help`} className="max-w-prose text-sm text-muted">
          {helper}
        </p>
      ) : null}
      {children}
      {messages.length ? <FieldError id={`${id}-error`} messages={messages} /> : null}
    </div>
  );
}

export function FieldError({ id, messages }: { id: string; messages: string[] }) {
  return (
    <p id={id} className="flex items-start gap-2 text-error">
      <Icon name="error" className="mt-1 size-5 shrink-0" />
      <span>
        <strong>Error: </strong>
        {messages.join(" ")}
      </span>
    </p>
  );
}

const CONTROL =
  "w-full rounded-sm border border-field-border bg-paper px-3.5 py-2.5 text-ink placeholder:text-muted aria-invalid:border-error aria-invalid:border-2 focus-visible:outline-offset-1";

type ControlProps = { invalid?: boolean; describedBy?: string };

export function TextInput({
  invalid,
  describedBy,
  className,
  ...rest
}: ControlProps & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      aria-invalid={invalid || undefined}
      aria-describedby={describedBy}
      className={cx(CONTROL, "min-h-12", className)}
      {...rest}
    />
  );
}

export function Textarea({
  invalid,
  describedBy,
  className,
  rows = 5,
  ...rest
}: ControlProps & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      rows={rows}
      aria-invalid={invalid || undefined}
      aria-describedby={describedBy}
      className={cx(CONTROL, "min-h-32 leading-relaxed", className)}
      {...rest}
    />
  );
}

export function Select({
  invalid,
  describedBy,
  className,
  options,
  ...rest
}: ControlProps &
  SelectHTMLAttributes<HTMLSelectElement> & {
    options: readonly { value: string; label: string }[];
  }) {
  return (
    <div className="relative">
      <select
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        className={cx(CONTROL, "min-h-12 appearance-none pr-11", className)}
        {...rest}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <Icon
        name="chevronDown"
        className="pointer-events-none absolute top-1/2 right-3.5 size-5 -translate-y-1/2 text-muted"
      />
    </div>
  );
}

/** A large checkbox with its label beside it; the whole row is clickable. */
export function Checkbox({
  id,
  label,
  helper,
  error,
  className,
  ...rest
}: {
  id: string;
  label: ReactNode;
  helper?: ReactNode;
  error?: string | string[];
  className?: string;
} & Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "id">) {
  const messages = Array.isArray(error) ? error : error ? [error] : [];
  return (
    <div className={cx("flex flex-col gap-1.5", className)}>
      <div className="flex items-start gap-3">
        <input
          id={id}
          type="checkbox"
          aria-invalid={messages.length ? true : undefined}
          aria-describedby={fieldDescribedBy(id, helper, messages)}
          className="mt-0.5 size-7 shrink-0 cursor-pointer rounded-sm accent-sage-600"
          {...rest}
        />
        <label htmlFor={id} className="cursor-pointer pt-0.5">
          {label}
        </label>
      </div>
      {helper ? (
        <p id={`${id}-help`} className="pl-10 text-sm text-muted">
          {helper}
        </p>
      ) : null}
      {messages.length ? (
        <div className="pl-10">
          <FieldError id={`${id}-error`} messages={messages} />
        </div>
      ) : null}
    </div>
  );
}
