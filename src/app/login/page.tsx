import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { loginAction } from "@/app/_actions/auth";
import { GoogleSignInButton, GoogleSignInMessage } from "@/components/auth/GoogleSignIn";
import { Field, Form, FormBotCheck, Hidden } from "@/components/forms/Form";
import { AuthShell } from "@/components/auth/AuthShell";
import { Loading } from "@/components/PageShell";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <AuthShell title="Sign in">
      <p className="mt-4 max-w-prose">
        You do not need an account to book a home visit. An account lets you see your requests in
        one place.
      </p>
      <p className="mt-3 max-w-prose">
        New here?{" "}
        <Link className="font-semibold text-[#3E5849] underline" href="/signup">
          Create a customer account
        </Link>
        .
      </p>
      <Suspense fallback={<Loading />}>
        <LoginForm searchParams={searchParams} />
      </Suspense>
      <ul className="mt-8 flex flex-col gap-3">
        <li>
          <Link className="text-[#3E5849] underline" href="/forgot-password">
            Forgot your password?
          </Link>
        </li>
      </ul>
    </AuthShell>
  );
}

async function LoginForm({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const sp = await searchParams;
  const next = typeof sp.next === "string" ? sp.next.slice(0, 200) : "";
  const signedOut = sp.signedOut;
  return (
    <>
      {signedOut ? (
        <p role="status" className="mt-6 rounded-lg bg-[#E3F1E3] px-4 py-3 text-[#2F6B3F]">
          {signedOut === "all"
            ? "You have been signed out on all devices."
            : "You have been signed out."}
        </p>
      ) : null}
      <GoogleSignInMessage reason={sp.google} />
      <Form action={loginAction} submitLabel="Sign in">
        <Field
          name="email"
          label="Email address"
          type="email"
          autoComplete="username"
          inputMode="email"
        />
        <Field name="password" label="Password" type="password" autoComplete="current-password" />
        <Hidden name="next" value={next} />
        <FormBotCheck action="login" onlyWhenAsked />
      </Form>
      <GoogleSignInButton next={next} intro="Customers can also sign in with a Google account." />
    </>
  );
}
