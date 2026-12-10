import type { ReactNode } from "react";

/** Plain page frame for account and staff pages (Part 4 brings the real layout). */
export function PageShell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main id="main" className="mx-auto max-w-3xl px-6 py-12 text-[#2E3732]">
      <h1 className="text-3xl font-semibold">{title}</h1>
      {children}
    </main>
  );
}

export function Loading() {
  return <p className="mt-6 text-[#596459]">Loading…</p>;
}
