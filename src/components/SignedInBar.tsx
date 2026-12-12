import Link from "next/link";

import { logoutAction } from "@/app/_actions/auth";

/** Small bar for signed-in areas: who is signed in, security settings, sign out. */
export function SignedInBar({ name, roleLabel }: { name: string; roleLabel: string }) {
  return (
    <header
      data-print-hide
      className="border-b border-[#DDD3C3] bg-[#EFE6D8] px-6 py-3 text-[#2E3732]"
    >
      <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3">
        <p>
          Signed in as <strong>{name}</strong> ({roleLabel})
        </p>
        <div className="flex items-center gap-5">
          <Link className="text-[#3E5849] underline" href="/security">
            Sign-in and security
          </Link>
          <form action={logoutAction}>
            <button type="submit" className="min-h-11 text-[#3E5849] underline">
              Sign out
            </button>
          </form>
        </div>
      </div>
    </header>
  );
}

export const ROLE_LABELS = {
  CUSTOMER: "Customer",
  PRACTITIONER: "Practitioner",
  REPRESENTATIVE: "Representative",
  ADMIN: "Administrator",
} as const;
