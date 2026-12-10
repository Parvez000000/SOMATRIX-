import type { ReactNode } from "react";

import { Breadcrumbs } from "@/components/ui/Breadcrumbs";

/** Top of an inner page: breadcrumb, heading and a short plain lead. Left-aligned. */
export function PageIntro({
  title,
  lead,
  crumb,
  children,
  aside,
}: {
  title: string;
  lead?: ReactNode;
  /** Label for this page in the breadcrumb (defaults to the title). */
  crumb?: string;
  children?: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <div className="border-b border-line bg-cream">
      <div className="mx-auto grid w-full max-w-6xl gap-8 px-5 pt-4 pb-12 sm:px-8 sm:pb-16 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
        <div className="max-w-2xl">
          <Breadcrumbs items={[{ href: "/", label: "Home" }, { label: crumb ?? title }]} />
          <h1 className="mt-6 text-4xl sm:text-5xl">{title}</h1>
          {lead ? <div className="mt-5 max-w-prose text-lg text-muted">{lead}</div> : null}
          {children}
        </div>
        {aside ? <div className="md:max-w-xs">{aside}</div> : null}
      </div>
    </div>
  );
}

/** Long-form text (policies, notes) with comfortable spacing and line length. */
export function Prose({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={
        "max-w-prose space-y-4 [&_h2]:mt-12 [&_h2]:text-2xl [&_h3]:mt-8 [&_h3]:text-xl [&_li]:mt-2 [&_ol]:list-decimal [&_ol]:pl-6 [&_ul]:list-disc [&_ul]:pl-6 [&_ul]:marker:text-clay-600 [&_a]:text-sage-700 [&_a]:underline " +
        className
      }
    >
      {children}
    </div>
  );
}
