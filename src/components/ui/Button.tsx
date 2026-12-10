import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";

import { cx } from "./cx";
import { Icon, type IconName } from "./Icon";

export type ButtonVariant = "primary" | "secondary" | "quiet";

const BASE =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-md px-6 py-2.5 font-bold leading-tight transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-70";

const VARIANTS: Record<ButtonVariant, string> = {
  // White text on sage600 (contrast checked in the brief).
  primary: "bg-sage-600 text-white hover:bg-sage-700",
  // Clay outline: a calm secondary action that does not compete with the primary.
  secondary: "border border-clay-600 bg-paper text-clay-700 hover:bg-clay-100",
  // A plain text link that still meets the 44 px target.
  quiet:
    "min-h-11 px-1 font-semibold text-sage-700 underline decoration-1 underline-offset-4 hover:decoration-2",
};

export function buttonClasses(variant: ButtonVariant = "primary", className?: string): string {
  return cx(
    variant === "quiet" ? "inline-flex items-center gap-2" : BASE,
    VARIANTS[variant],
    className,
  );
}

interface CommonProps {
  variant?: ButtonVariant;
  icon?: IconName;
  className?: string;
  children: ReactNode;
}

/** A link styled as a button. Use for navigation (for example "Book a Home Visit"). */
export function ButtonLink({
  href,
  variant = "primary",
  icon,
  className,
  children,
  ...rest
}: CommonProps & { href: string; "aria-label"?: string }) {
  const external = /^(tel:|mailto:)/.test(href);
  const content = (
    <>
      {icon ? <Icon name={icon} className="size-5 shrink-0" /> : null}
      <span>{children}</span>
    </>
  );
  return external ? (
    <a href={href} className={buttonClasses(variant, className)} {...rest}>
      {content}
    </a>
  ) : (
    <Link href={href} className={buttonClasses(variant, className)} {...rest}>
      {content}
    </Link>
  );
}

/** A real <button>. Use for form submits and actions. */
export function Button({
  variant = "primary",
  icon,
  className,
  children,
  type = "button",
  ...rest
}: CommonProps & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type={type} className={buttonClasses(variant, className)} {...rest}>
      {icon ? <Icon name={icon} className="size-5 shrink-0" /> : null}
      <span>{children}</span>
    </button>
  );
}
