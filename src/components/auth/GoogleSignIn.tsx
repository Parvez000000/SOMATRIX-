/**
 * "Continue with Google" for customers (docs/AUTH.md). A plain form that
 * posts to googleStartAction, so it also works without JavaScript. Hidden
 * when Google sign-in is not configured. The button follows Google's
 * branding rules (their "G" mark, white fill, grey outline).
 */
import "server-only";

import { googleStartAction } from "@/app/_actions/auth";
import { googleSignInEnabled } from "@/lib/providers/google";

const MESSAGES: Record<string, string> = {
  expired: "That Google sign-in took too long or was started in another browser. Please try again.",
  cancelled:
    "Google sign-in was cancelled. You can try again, or sign in with your email and password.",
  failed:
    "We could not sign you in with Google. Please try again, or sign in with your email and password.",
  staff: "Staff accounts sign in with their email address and password, not with Google.",
  unverified:
    "Google has not confirmed this email address yet, so it cannot be used to sign in here.",
  busy: "Too many attempts. Please wait a few minutes and try again.",
};

/** The message for a `?google=` reason code on the sign-in page, if any. */
export function GoogleSignInMessage({ reason }: { reason: unknown }) {
  const message =
    typeof reason === "string" && Object.hasOwn(MESSAGES, reason) ? MESSAGES[reason] : null;
  if (!message) return null;
  return (
    <div
      role="alert"
      className="mt-6 max-w-prose rounded-lg border border-[#9B2C2C] bg-[#FBE9E7] px-4 py-3 text-[#9B2C2C]"
    >
      <p>
        <strong>Problem: </strong>
        {message}
      </p>
    </div>
  );
}

export function GoogleSignInButton({ next = "", intro }: { next?: string; intro: string }) {
  if (!googleSignInEnabled()) return null;
  return (
    <section aria-label="Sign in with Google" className="mt-8 max-w-md">
      <p className="text-[#596459]">{intro}</p>
      <form action={googleStartAction} className="mt-3">
        <input type="hidden" name="next" value={next} />
        <button
          type="submit"
          className="inline-flex min-h-11 items-center gap-3 rounded-lg border border-[#747775] bg-[#FFFFFF] px-5 py-2 font-semibold text-[#1F1F1F] hover:bg-[#F7F7F7] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#3E5849]"
        >
          <svg aria-hidden="true" focusable="false" viewBox="0 0 48 48" className="size-5">
            <path
              fill="#EA4335"
              d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
            />
            <path
              fill="#4285F4"
              d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
            />
            <path
              fill="#FBBC05"
              d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
            />
            <path
              fill="#34A853"
              d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
            />
          </svg>
          Continue with Google
        </button>
      </form>
      <p className="mt-3 text-sm text-[#596459]">
        For customers only. We receive your name and email address from Google, nothing else.
      </p>
    </section>
  );
}
