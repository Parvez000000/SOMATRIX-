import type { ReactNode } from "react";

import { Notice } from "@/components/ui/Notice";
import { Section } from "@/components/ui/Section";

import { PageIntro, Prose } from "./PageIntro";

/** Frame for policy pages. Every one carries a visible NEEDS LEGAL REVIEW notice until reviewed. */
export function LegalPage({
  title,
  lead,
  children,
}: {
  title: string;
  lead: string;
  children: ReactNode;
}) {
  return (
    <>
      <PageIntro title={title} lead={<p>{lead}</p>} />
      <Section>
        <Notice tone="warning" title="NEEDS LEGAL REVIEW" className="max-w-prose">
          <p>
            This is placeholder text written to show what this page will cover. It has not been
            reviewed by a lawyer and is not yet SOMATRIX&rsquo;s final policy.
          </p>
        </Notice>
        <Prose className="mt-10">{children}</Prose>
      </Section>
    </>
  );
}

/** An inline marker for a value still to be provided (listed in docs/PLACEHOLDERS.md). */
export function Placeholder({ children }: { children: ReactNode }) {
  return (
    <span className="rounded-sm border border-dashed border-warning/50 bg-warning-bg px-1.5 py-0.5 text-warning">
      [{children}]
    </span>
  );
}
