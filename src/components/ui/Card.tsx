import type { ElementType, ReactNode } from "react";

import { cx } from "./cx";

/** Paper card with a thin cream border. No heavy shadow. */
export function Card({
  as: Tag = "div",
  className,
  children,
  ...rest
}: {
  as?: ElementType;
  className?: string;
  children: ReactNode;
  "aria-labelledby"?: string;
}) {
  return (
    <Tag className={cx("rounded-lg border border-line bg-paper p-5 sm:p-7", className)} {...rest}>
      {children}
    </Tag>
  );
}
