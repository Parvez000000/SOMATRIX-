import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import {
  changePasswordAction,
  disableMfaAction,
  logoutAllAction,
  regenerateRecoveryCodesAction,
  unlinkGoogleAction,
} from "@/app/_actions/auth";
import { CustomerFrame } from "@/components/account/CustomerFrame";
import { Field, Form } from "@/components/forms/Form";
import { Loading, PageShell } from "@/components/PageShell";
import { ROLE_LABELS, SignedInBar } from "@/components/SignedInBar";
import { MFA_ALLOWED_ROLES, MFA_REQUIRED_ROLES } from "@/server/auth/policy";
import { requireActiveSession } from "@/server/auth/session";
import { actorFromSession } from "@/server/repositories/sessions";
import { countUnusedRecoveryCodes } from "@/server/repositories/mfa";
import { signInMethods } from "@/server/repositories/oauth";

export const metadata: Metadata = { title: "Sign-in and security", robots: { index: false } };

export default function SecurityPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Security />
    </Suspense>
  );
}

async function Security() {
  const session = await requireActiveSession();
  const actor = actorFromSession(session);
  const unused = session.totpEnabled ? await countUnusedRecoveryCodes(actor) : 0;
  const mfaRequired = MFA_REQUIRED_ROLES.includes(session.role);
  const mfaAllowed = MFA_ALLOWED_ROLES.includes(session.role);
  const methods = await signInMethods(session);
  const content = (
    <>
      <section className="mt-8" aria-labelledby="pw">
        <h2 id="pw" className="text-2xl font-semibold">
          {methods.hasPassword ? "Change your password" : "Password"}
        </h2>
        {methods.hasPassword ? (
          <>
            <p className="mt-2 max-w-prose">Changing it signs you out on your other devices.</p>
            <Form action={changePasswordAction} submitLabel="Change password">
              <Field
                name="currentPassword"
                label="Current password"
                type="password"
                autoComplete="current-password"
              />
              <Field
                name="password"
                label="New password"
                type="password"
                autoComplete="new-password"
                helper="At least 10 characters."
              />
            </Form>
          </>
        ) : (
          <p className="mt-2 max-w-prose">
            You sign in with Google, so this account has no password. To add one, use{" "}
            <Link className="text-[#3E5849] underline" href="/forgot-password">
              Forgot your password
            </Link>{" "}
            and we will email you a link to set it.
          </p>
        )}
      </section>

      {session.role === "CUSTOMER" ? (
        <section className="mt-12" aria-labelledby="google">
          <h2 id="google" className="text-2xl font-semibold">
            Google sign-in
          </h2>
          {!methods.googleLinked ? (
            <p className="mt-2 max-w-prose">
              Not connected. You can connect Google by choosing Continue with Google on the sign-in
              page with the same email address.
            </p>
          ) : methods.hasPassword ? (
            <>
              <p className="mt-2 max-w-prose">
                Your account is connected to Google. If you disconnect it, sign in with your email
                and password instead.
              </p>
              <Form action={unlinkGoogleAction} submitLabel="Disconnect Google" secondary>
                <Field
                  name="currentPassword"
                  label="Current password"
                  type="password"
                  autoComplete="current-password"
                />
              </Form>
            </>
          ) : (
            <p className="mt-2 max-w-prose">
              Your account is connected to Google. To disconnect it, first add a password (see
              above), so you can still sign in afterwards.
            </p>
          )}
        </section>
      ) : null}

      {mfaAllowed ? (
        <section className="mt-12" aria-labelledby="mfa">
          <h2 id="mfa" className="text-2xl font-semibold">
            Two-step verification
          </h2>
          {session.totpEnabled ? (
            <>
              <p className="mt-2 max-w-prose">
                Two-step verification is on. You have {unused} unused recovery{" "}
                {unused === 1 ? "code" : "codes"}.
              </p>
              <h3 className="mt-6 text-xl font-semibold">Get new recovery codes</h3>
              <p className="mt-1 max-w-prose">Your old codes will stop working.</p>
              <Form action={regenerateRecoveryCodesAction} submitLabel="Get new codes" secondary>
                <Field
                  name="totpCode"
                  label="Current 6-digit code from your app"
                  autoComplete="one-time-code"
                  inputMode="numeric"
                />
              </Form>
              {mfaRequired ? (
                <p className="mt-6 max-w-prose text-[#596459]">
                  Your role needs two-step verification, so it cannot be turned off.
                </p>
              ) : (
                <>
                  <h3 className="mt-6 text-xl font-semibold">Turn off two-step verification</h3>
                  <Form action={disableMfaAction} submitLabel="Turn off" secondary>
                    <Field
                      name="totpCode"
                      label="Current 6-digit code from your app"
                      autoComplete="one-time-code"
                      inputMode="numeric"
                    />
                  </Form>
                </>
              )}
            </>
          ) : (
            <p className="mt-2 max-w-prose">
              Two-step verification is off.{" "}
              <Link className="text-[#3E5849] underline" href="/login/setup-2fa">
                Set it up
              </Link>
            </p>
          )}
        </section>
      ) : null}

      <section className="mt-12" aria-labelledby="devices">
        <h2 id="devices" className="text-2xl font-semibold">
          Signed-in devices
        </h2>
        <p className="mt-2 max-w-prose">
          If you signed in on a shared or lost device, sign out everywhere. You will need to sign in
          again here too.
        </p>
        <form action={logoutAllAction} className="mt-4">
          <button
            type="submit"
            className="min-h-11 rounded-lg border border-[#A85A3C] bg-[#FFFDF9] px-5 py-2 font-semibold text-[#8F4A30]"
          >
            Sign out of all devices
          </button>
        </form>
      </section>
    </>
  );
  // Customers get the branded account frame; staff keep the plain bar
  // (their own areas link here from their top bar).
  if (session.role === "CUSTOMER") {
    return (
      <CustomerFrame name={session.name} title="Sign-in and security">
        <div className="[&>section:first-child]:mt-0">{content}</div>
      </CustomerFrame>
    );
  }
  return (
    <>
      <SignedInBar name={session.name} roleLabel={ROLE_LABELS[session.role]} />
      <PageShell title="Sign-in and security">{content}</PageShell>
    </>
  );
}
