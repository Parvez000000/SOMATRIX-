"use client";

import { ErrorView } from "@/components/site/ErrorView";
import { Button, ButtonLink } from "@/components/ui/Button";

/**
 * Shown when a page fails. The message is generic; the reference is the
 * error digest that the server logs next to the error, so support can find it.
 */
export function ErrorContent({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <ErrorView
      title="Something went wrong on our side"
      actions={
        <>
          <Button onClick={reset}>Try again</Button>
          <ButtonLink href="/" variant="quiet">
            Go to the home page
          </ButtonLink>
        </>
      }
      reference={error.digest ? <p>Reference: {error.digest}</p> : null}
    >
      <p>
        Sorry, this page did not load. Please try again. If it keeps happening, contact us and
        mention the reference below.
      </p>
    </ErrorView>
  );
}
