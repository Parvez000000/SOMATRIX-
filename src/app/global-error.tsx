"use client";

import "./globals.css";

/** Last-resort error page when the root layout itself fails. Plain and self-contained. */
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  return (
    <html lang="en-IN">
      <body className="bg-cream text-ink">
        <main id="main" className="mx-auto max-w-2xl px-6 py-20">
          <h1 className="font-serif text-4xl">Something went wrong on our side</h1>
          <p className="mt-4 text-lg">
            Sorry, the site did not load. Please try again in a few minutes. For urgent help, call{" "}
            <a href="tel:112" className="font-bold text-sage-700 underline">
              112
            </a>
            .
          </p>
          {error.digest ? (
            <p className="mt-6 text-sm text-muted">Reference: {error.digest}</p>
          ) : null}
          <p className="mt-6">
            {/* A full page load, not client navigation, since the app shell failed. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/" className="font-semibold text-sage-700 underline">
              Go to the home page
            </a>
          </p>
        </main>
      </body>
    </html>
  );
}
