"use client";

/**
 * A password box with a Show / Hide button, used for every password on the
 * site (sign in, sign up, reset, invitation, change password).
 *
 * - Hidden by default. The button is an eye icon only: an open eye while
 *   the password is hidden, a crossed-out eye while it is shown. Its name
 *   ("Show password" / "Hide password") is screen-reader text and
 *   shown as a tooltip, with a short polite announcement after each tap.
 * - The password is hidden again as soon as its form is submitted, so it is
 *   never left on screen (or in a browser's saved form state) as plain text.
 * - The input keeps its name, id and autocomplete value, so password
 *   managers and autofill still work. Spell checking, autocorrect and
 *   auto-capitalisation are off: while shown as text, a browser must not
 *   send the password to a spelling service or change what was typed.
 */
import { type InputHTMLAttributes, useEffect, useRef, useState } from "react";

import { cx } from "./cx";
import { Icon } from "./Icon";

/** The button's accessible name (and tooltip) for the current state. */
export function passwordToggleLabel(visible: boolean): string {
  return visible ? "Hide password" : "Show password";
}

/** What screen readers hear after a tap (nothing before the first tap). */
export function passwordToggleAnnouncement(visible: boolean | null): string {
  if (visible === null) return "";
  return visible ? "Your password is shown." : "Your password is hidden.";
}

export type PasswordInputProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "type" | "id" | "spellCheck" | "autoCapitalize" | "autoCorrect"
> & {
  id: string;
};

export function PasswordInput({ id, className, ...rest }: PasswordInputProps) {
  const [visible, setVisible] = useState(false);
  // null until the first tap, so nothing is announced when the page loads.
  const [announced, setAnnounced] = useState<boolean | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Hide again whenever the surrounding form is submitted.
  useEffect(() => {
    const form = inputRef.current?.form;
    if (!form) return;
    const hide = () => {
      setVisible(false);
      setAnnounced(null);
    };
    form.addEventListener("submit", hide, { capture: true });
    return () => form.removeEventListener("submit", hide, { capture: true });
  }, []);

  function toggle() {
    const next = !visible;
    setVisible(next);
    setAnnounced(next);
  }

  return (
    <div className="relative">
      <input
        {...rest}
        ref={inputRef}
        id={id}
        type={visible ? "text" : "password"}
        spellCheck={false}
        autoCapitalize="none"
        autoCorrect="off"
        data-password-visible={visible ? "true" : "false"}
        className={cx("w-full pr-14", className)}
      />
      <button
        type="button"
        onClick={toggle}
        aria-controls={id}
        title={passwordToggleLabel(visible)}
        className="absolute top-1/2 right-1 inline-flex size-11 -translate-y-1/2 items-center justify-center rounded-md text-[#3E5849] hover:bg-[#E3EBE1] focus-visible:outline-3 focus-visible:outline-offset-0 focus-visible:outline-[#3E5849]"
      >
        <Icon name={visible ? "eyeOff" : "eye"} className="size-6 shrink-0" />
        {/* Screen-reader text rather than aria-label, so the button never
            counts as a second "Password" label for the box it controls. */}
        <span className="sr-only">{passwordToggleLabel(visible)}</span>
      </button>
      <span className="sr-only" aria-live="polite">
        {passwordToggleAnnouncement(announced)}
      </span>
    </div>
  );
}
