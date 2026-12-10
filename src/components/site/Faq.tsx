import type { ReactNode } from "react";

import { Icon } from "@/components/ui/Icon";

/** One question that opens in place. Uses <details>, so it works without JavaScript. */
export function FaqItem({ question, children }: { question: string; children: ReactNode }) {
  return (
    <details className="group border-b border-line">
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-4 font-serif text-xl font-semibold text-ink marker:hidden hover:text-sage-700 [&::-webkit-details-marker]:hidden">
        <span>{question}</span>
        <Icon
          name="chevronDown"
          className="size-6 shrink-0 text-clay-700 transition-transform duration-150 group-open:rotate-180"
        />
      </summary>
      <div className="max-w-prose space-y-3 pb-6">{children}</div>
    </details>
  );
}
