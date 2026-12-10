"use client";

import { ErrorContent } from "@/components/site/ErrorContent";

/** Errors on public pages keep the site header and footer (the layout supplies <main>). */
export default function PublicErrorPage(props: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <ErrorContent {...props} />;
}
