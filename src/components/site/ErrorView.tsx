import type { ReactNode } from "react";

import { DoorwayIllustration } from "./Illustrations";

/** The body of the 404 and error pages: calm, generic, with a reference. */
export function ErrorView({
  title,
  children,
  reference,
  actions,
}: {
  title: string;
  children: ReactNode;
  reference?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="mx-auto grid w-full max-w-6xl gap-10 px-5 py-16 sm:px-8 sm:py-24 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] md:items-center">
      <div>
        <h1 className="text-4xl sm:text-5xl">{title}</h1>
        <div className="mt-5 max-w-prose space-y-3 text-lg">{children}</div>
        {actions ? (
          <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">{actions}</div>
        ) : null}
        {reference ? <div className="mt-8 text-sm text-muted">{reference}</div> : null}
      </div>
      <DoorwayIllustration className="hidden w-full max-w-sm md:block" />
    </div>
  );
}
