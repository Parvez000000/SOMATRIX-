import type { ReactNode } from "react";

import { cx } from "./cx";
import { Icon, type IconName } from "./Icon";

export type NoticeTone = "info" | "important" | "warning" | "error" | "success";

const TONES: Record<NoticeTone, { box: string; icon: IconName; text: string; word: string }> = {
  info: { box: "bg-sky-100 border-line", icon: "info", text: "text-ink", word: "Note" },
  important: {
    box: "bg-clay-100 border-clay-600/40",
    icon: "important",
    text: "text-ink",
    word: "Important",
  },
  warning: {
    box: "bg-warning-bg border-warning/30",
    icon: "warning",
    text: "text-warning",
    word: "Warning",
  },
  error: { box: "bg-error-bg border-error/30", icon: "error", text: "text-error", word: "Error" },
  success: {
    box: "bg-success-bg border-success/30",
    icon: "checkCircle",
    text: "text-success",
    word: "Done",
  },
};

/**
 * A message box. Every tone has an icon and a visible title, so the meaning
 * never depends on colour alone. Errors are announced as alerts.
 */
export function Notice({
  tone = "info",
  title,
  children,
  className,
  role,
}: {
  tone?: NoticeTone;
  /** Defaults to a word for the tone ("Important", "Warning"...). */
  title?: ReactNode;
  children?: ReactNode;
  className?: string;
  role?: "alert" | "status" | "note";
}) {
  const t = TONES[tone];
  return (
    <div
      role={role ?? (tone === "error" ? "alert" : undefined)}
      className={cx("flex gap-3 rounded-md border px-4 py-3.5 sm:px-5 sm:py-4", t.box, className)}
    >
      <Icon name={t.icon} className={cx("mt-0.5 size-6 shrink-0", t.text)} />
      <div className="min-w-0 flex-1">
        <p className={cx("font-bold", t.text)}>{title ?? t.word}</p>
        {children ? <div className="mt-1 space-y-2 text-ink">{children}</div> : null}
      </div>
    </div>
  );
}
