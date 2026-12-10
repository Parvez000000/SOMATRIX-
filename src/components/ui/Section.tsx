import type { ReactNode } from "react";

import { cx } from "./cx";

/** A full-width band. Alternate cream and sand down a page. */
export function Section({
  tone = "cream",
  id,
  labelledBy,
  className,
  innerClassName,
  children,
}: {
  tone?: "cream" | "sand" | "sage";
  id?: string;
  labelledBy?: string;
  className?: string;
  innerClassName?: string;
  children: ReactNode;
}) {
  const bg = tone === "sand" ? "bg-sand" : tone === "sage" ? "bg-sage-100" : "bg-cream";
  return (
    <section
      id={id}
      aria-labelledby={labelledBy}
      className={cx(bg, tone !== "cream" && "border-y border-line", "py-14 sm:py-20", className)}
    >
      <div className={cx("mx-auto w-full max-w-6xl px-5 sm:px-8", innerClassName)}>{children}</div>
    </section>
  );
}

/** A small label above a heading. Plain text, not a badge. */
export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cx("font-bold text-clay-700", className)}>{children}</p>;
}
