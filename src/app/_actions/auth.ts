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
