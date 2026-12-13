"use server";

/**
 * Server actions for signing in and account security. Each one runs:
 * CSRF (same-origin) check -> authenticate -> authorize -> validate -> act.
 * Validation and authorization happen again inside the repositories.
 */
import { redirect } from "next/navigation";

import { echoFields, errorToFormState, formToObject } from "@/server/auth/actionState";
import { getRequestContext } from "@/server/auth/context";
import { assertSameOrigin } from "@/server/auth/csrf";
import type { FormState } from "@/server/auth/formState";
import { homePathFor, safeNextPath } from "@/server/auth/gate";
import {
  clearSessionCookie,
  getSession,
  getSessionToken,
  requireActiveSession,
  setSessionCookie,
} from "@/server/auth/session";
import { actorFromSession } from "@/server/repositories/sessions";
import {
  changePassword,
  requestPasswordReset,
  resendVerification,
  resetPassword,
  signUpCustomer,
  verifyEmail,
} from "@/server/repositories/accounts";
import {
  confirmEnrolment,
  disableMfa,
  regenerateRecoveryCodes,
  verifyMfaChallenge,
} from "@/server/repositories/mfa";
import { login, logout, logoutAllDevices } from "@/server/repositories/sessions";
import { acceptInvitation } from "@/server/repositories/staff";
import {
  buildGoogleAuthorizeUrl,
  exchangeGoogleCode,
  googleSignInEnabled,
} from "@/lib/providers/google";
import { pkceChallenge, randomUrlToken, safeEqual } from "@/lib/security/oauthFlow";
import {
  clearSignupCookie,
  readSignupCookie,
  setFlowCookie,
  setSignupCookie,
  takeFlowCookie,
} from "@/server/auth/googleCookies";
import { completeGoogleSignup, signInWithGoogle, unlinkGoogle } from "@/server/repositories/oauth";
import { RateLimitedError } from "@/server/security/rateLimit";

/** The same message for every failed sign-in, whatever the reason. */
const LOGIN_FAILED =
  "The email or password is not right, or the account is locked for a short time after too many attempts. " +
  "Please check and try again, or reset your password.";

const LOGIN_BOT_CHECK = "Please also complete the security check below.";

export async function loginAction(_prev: FormState, form: FormData): Promise<FormState> {
  const ctx = await getRequestContext();
  let target: string;
  try {
    await assertSameOrigin();
    const { next, botCheckToken, ...creds } = formToObject(form, [
      "email",
      "password",
      "next",
      "botCheckToken",
    ]);
    const res = await login(creds, ctx, { previousToken: await getSessionToken(), botCheckToken });
    if (!res.ok) {
      return {
        status: "error",
        message: res.botCheck ? `${LOGIN_FAILED} ${LOGIN_BOT_CHECK}` : LOGIN_FAILED,
        values: echoFields(form, ["email"]),
        botCheck: res.botCheck,
      };
    }
    await setSessionCookie(res.token, res.expiresAt);
    target =
      res.stage === "MFA_CHALLENGE"
        ? "/login/2fa"
        : res.stage === "MFA_ENROLMENT"
          ? "/login/setup-2fa"
          : safeNextPath(next, res.role);
  } catch (err) {
    return { ...errorToFormState(err, ctx), values: echoFields(form, ["email"]) };
  }
  redirect(target);
}

export async function mfaChallengeAction(_prev: FormState, form: FormData): Promise<FormState> {
  const ctx = await getRequestContext();
  let target: string;
  try {
    await assertSameOrigin();
    const session = await getSession();
    if (!session || session.stage !== "MFA_CHALLENGE") redirect("/login");
    const res = await verifyMfaChallenge(session, formToObject(form, ["code"]), ctx);
    if (!res.ok) {
      return {
        status: "error",
        message: "That code did not work. Check the time on your phone and try a new code.",
        fieldErrors: { code: ["That code did not work."] },
      };
    }
    await setSessionCookie(res.session.token, res.session.expiresAt);
    target = homePathFor(res.session.role);
  } catch (err) {
    return errorToFormState(err, ctx);
  }
  redirect(target);
}

export async function confirmEnrolmentAction(_prev: FormState, form: FormData): Promise<FormState> {
  const ctx = await getRequestContext();
  try {
    await assertSameOrigin();
    const session = await getSession();
    if (!session || session.totpEnabled) redirect("/login");
    if (session.stage === "MFA_CHALLENGE") redirect("/login/2fa");
    const res = await confirmEnrolment(session, formToObject(form, ["code"]), ctx);
    if (!res.ok) {
      return {
        status: "error",
        message:
          "That code did not work. Make sure you scanned the code on this page and try again.",
        fieldErrors: { code: ["That code did not work."] },
      };
    }
    await setSessionCookie(res.session.token, res.session.expiresAt);
    return { status: "ok", recoveryCodes: res.recoveryCodes };
  } catch (err) {
    return errorToFormState(err, ctx);
  }
}

export async function logoutAction(): Promise<void> {
  const ctx = await getRequestContext();
  await assertSameOrigin();
  await logout(await getSessionToken(), ctx);
  await clearSessionCookie();
  redirect("/login?signedOut=1");
}

export async function logoutAllAction(): Promise<void> {
  const ctx = await getRequestContext();
  await assertSameOrigin();
  const session = await requireActiveSession();
  await logoutAllDevices(session, ctx);
  await clearSessionCookie();
  redirect("/login?signedOut=all");
}

export async function signupAction(_prev: FormState, form: FormData): Promise<FormState> {
  const ctx = await getRequestContext();
  try {
    await assertSameOrigin();
    const { botCheckToken, ...input } = formToObject(form, [
      "name",
      "email",
      "password",
      "mobile",
      "privacyConsent",
      "botCheckToken",
    ]);
    await signUpCustomer(input, ctx, new Date(), botCheckToken);
    return { status: "ok" };
  } catch (err) {
    return {
      ...errorToFormState(err, ctx),
      values: echoFields(form, ["name", "email", "mobile", "privacyConsent"]),
    };
  }
}

export async function verifyEmailAction(_prev: FormState, form: FormData): Promise<FormState> {
  const ctx = await getRequestContext();
  try {
    await assertSameOrigin();
    const ok = await verifyEmail(formToObject(form, ["token"]).token);
    return ok
      ? { status: "ok" }
      : {
          status: "error",
          message: "This link has expired or has already been used. You can ask for a new one.",
        };
  } catch (err) {
    return errorToFormState(err, ctx);
  }
}

export async function resendVerificationAction(
  _prev: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await getRequestContext();
  try {
    await assertSameOrigin();
    await resendVerification(formToObject(form, ["email"]), ctx);
    return { status: "ok" };
  } catch (err) {
    return errorToFormState(err, ctx);
  }
}

export async function forgotPasswordAction(_prev: FormState, form: FormData): Promise<FormState> {
  const ctx = await getRequestContext();
  try {
    await assertSameOrigin();
    await requestPasswordReset(formToObject(form, ["email"]), ctx);
    return { status: "ok" };
  } catch (err) {
    return errorToFormState(err, ctx);
  }
}

export async function resetPasswordAction(_prev: FormState, form: FormData): Promise<FormState> {
  const ctx = await getRequestContext();
  try {
    await assertSameOrigin();
    const ok = await resetPassword(formToObject(form, ["token", "password"]), ctx);
    if (!ok) {
      return {
        status: "error",
        message: "This link has expired or has already been used. Please ask for a new one.",
      };
    }
    // Every session of this user is revoked server-side; the cookie is left
    // alone so the page does not refresh and drop the success message.
    return { status: "ok" };
  } catch (err) {
    return { ...errorToFormState(err, ctx), values: echoFields(form, ["token"]) };
  }
}

export async function acceptInvitationAction(_prev: FormState, form: FormData): Promise<FormState> {
  const ctx = await getRequestContext();
  try {
    await assertSameOrigin();
    const ok = await acceptInvitation(formToObject(form, ["token", "password"]), ctx);
    if (!ok) {
      return {
        status: "error",
        message:
          "This invitation has expired or has already been used. Ask an administrator for a new one.",
      };
    }
    // Every session of this user is revoked server-side; the cookie is left
    // alone so the page does not refresh and drop the success message.
    return { status: "ok" };
  } catch (err) {
    return { ...errorToFormState(err, ctx), values: echoFields(form, ["token"]) };
  }
}

export async function changePasswordAction(_prev: FormState, form: FormData): Promise<FormState> {
  const ctx = await getRequestContext();
  try {
    await assertSameOrigin();
    const session = await requireActiveSession();
    const res = await changePassword(
      session,
      formToObject(form, ["currentPassword", "password"]),
      ctx,
    );
    if (!res.ok) {
      return {
        status: "error",
        message: "Your current password is not right.",
        fieldErrors: { currentPassword: ["Your current password is not right."] },
      };
    }
    await setSessionCookie(res.token, res.expiresAt);
    return {
      status: "ok",
      message: "Your password has been changed. You have been signed out on your other devices.",
    };
  } catch (err) {
    return errorToFormState(err, ctx);
  }
}

export async function regenerateRecoveryCodesAction(
  _prev: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await getRequestContext();
  try {
    await assertSameOrigin();
    const actor = actorFromSession(await requireActiveSession());
    const codes = await regenerateRecoveryCodes(
      actor,
      { code: formToObject(form, ["totpCode"]).totpCode ?? "" },
      ctx,
    );
    return { status: "ok", recoveryCodes: codes };
  } catch (err) {
    return errorToFormState(err, ctx);
  }
}

export async function disableMfaAction(_prev: FormState, form: FormData): Promise<FormState> {
  const ctx = await getRequestContext();
  try {
    await assertSameOrigin();
    const actor = actorFromSession(await requireActiveSession());
    const ok = await disableMfa(
      actor,
      { code: formToObject(form, ["totpCode"]).totpCode ?? "" },
      ctx,
    );
    if (!ok)
      return { status: "error", message: "Two-step verification is required for your role." };
    return { status: "ok", message: "Two-step verification is now off." };
  } catch (err) {
    return errorToFormState(err, ctx);
  }
}

// ------------------------------------------------------------------ Sign in with Google (customers)

/**
 * "Continue with Google" on the sign-in and sign-up pages. A POST, so a
 * sign-in can only be started from this site: it stores this browser's state,
 * PKCE verifier and nonce in a signed cookie, then sends the person to Google.
 */
export async function googleStartAction(form: FormData): Promise<void> {
  await assertSameOrigin();
  if (!googleSignInEnabled()) redirect("/login");
  const { next } = formToObject(form, ["next"]);
  const verifier = randomUrlToken();
  const flow = {
    state: randomUrlToken(),
    verifier,
    nonce: randomUrlToken(),
    // Only a plain internal path is kept; safeNextPath checks it again on return.
    next: typeof next === "string" && /^\/[\w\-/]{0,199}$/.test(next) ? next : "",
  };
  await setFlowCookie(flow);
  redirect(
    buildGoogleAuthorizeUrl({
      state: flow.state,
      nonce: flow.nonce,
      codeChallenge: pkceChallenge(verifier),
    }),
  );
}

/**
 * Finishes "Continue with Google". Google sends the person back to the
 * /login/google page with a one-time code (a GET, which changes nothing);
 * that page posts the code and state here. Acts only when the state matches
 * the signed flow cookie set by googleStartAction in this same browser (no
 * login CSRF), and the code is redeemed with that browser's PKCE verifier.
 * The flow cookie is single use. Failures go back to /login with a reason code.
 */
export async function googleFinishAction(_prev: FormState, form: FormData): Promise<FormState> {
  const ctx = await getRequestContext();
  let target: string;
  try {
    await assertSameOrigin();
    if (!googleSignInEnabled()) redirect("/login");
    const { code, state } = formToObject(form, ["code", "state"]);
    const flow = await takeFlowCookie();
    if (!flow) redirect("/login?google=expired");
    if (typeof state !== "string" || !safeEqual(state, flow.state))
      redirect("/login?google=failed");
    if (typeof code !== "string" || code.length < 1 || code.length > 2048) {
      redirect("/login?google=failed");
    }
    const identity = await exchangeGoogleCode(code, flow.verifier, flow.nonce);
    if (!identity) redirect("/login?google=failed");
    const result = await signInWithGoogle(identity, ctx, {
      previousToken: await getSessionToken(),
    });
    if (result.kind === "refused") {
      redirect(
        `/login?google=${result.reason === "STAFF" ? "staff" : result.reason === "UNVERIFIED_EMAIL" ? "unverified" : "failed"}`,
      );
    }
    if (result.kind === "needsSignup") {
      await setSignupCookie(identity);
      target = "/signup/google";
    } else {
      await setSessionCookie(result.token, result.expiresAt);
      target =
        result.stage === "MFA_CHALLENGE"
          ? "/login/2fa"
          : result.stage === "MFA_ENROLMENT"
            ? "/login/setup-2fa"
            : safeNextPath(flow.next, result.role);
    }
  } catch (err) {
    if (err instanceof RateLimitedError) redirect("/login?google=busy");
    return errorToFormState(err, ctx);
  }
  redirect(target);
}

/** The short "finish creating your account" form after a first Google sign-in. */
export async function completeGoogleSignupAction(
  _prev: FormState,
  form: FormData,
): Promise<FormState> {
  const ctx = await getRequestContext();
  const fields = ["name", "mobile", "privacyConsent"] as const;
  try {
    await assertSameOrigin();
    const pending = await readSignupCookie();
    if (!pending) {
      return {
        status: "error",
        message:
          "This sign-up has timed out. Please go back to the sign-in page and choose Continue with Google again.",
      };
    }
    const session = await completeGoogleSignup(pending, formToObject(form, fields), ctx, {
      previousToken: await getSessionToken(),
    });
    if (!session) {
      await clearSignupCookie();
      return {
        status: "error",
        message:
          "An account already uses this Google account or email address. Please go back to the sign-in page and choose Continue with Google again.",
      };
    }
    await clearSignupCookie();
    await setSessionCookie(session.token, session.expiresAt);
  } catch (err) {
    return { ...errorToFormState(err, ctx), values: echoFields(form, [...fields]) };
  }
  redirect("/account");
}

/** Security page: disconnect Google from the signed-in customer's account. */
export async function unlinkGoogleAction(_prev: FormState, form: FormData): Promise<FormState> {
  const ctx = await getRequestContext();
  try {
    await assertSameOrigin();
    const session = await requireActiveSession();
    const res = await unlinkGoogle(session, formToObject(form, ["currentPassword"]), ctx);
    if (res === "wrongPassword") {
      return {
        status: "error",
        message: "Your current password is not right.",
        fieldErrors: { currentPassword: ["Your current password is not right."] },
      };
    }
    return {
      status: "ok",
      message:
        res === "ok"
          ? "Google is disconnected. Sign in with your email and password from now on."
          : "Google was not connected to this account.",
    };
  } catch (err) {
    return errorToFormState(err, ctx);
  }
}
