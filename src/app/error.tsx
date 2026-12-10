"use client";

import { ErrorContent } from "@/components/site/ErrorContent";

export default function ErrorPage(props: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main id="main" tabIndex={-1} className="focus:outline-none">
      <ErrorContent {...props} />
    </main>
  );
}
