/**
 * Who may call each server action (Part 11). src/proxy.ts checks this
 * BEFORE Next.js runs the action, so a call without the right session gets
 * a real HTTP 401 (no session) or 404 (wrong role, so staff actions are not
 * revealed). An action that is not listed here is refused with 404: default
 * deny. Every action still authenticates and authorizes itself as well
 * (runFormAction / requireRoleOr404 and the repositories' `can` checks).
 *
 * Pure, so unit tested. tests/unit/apiInventory.test.ts checks this table
 * against every exported server action and docs/API_INVENTORY.md.
 */
import type { Role } from "@/generated/prisma/enums";

import type { SessionStage } from "@/server/auth/policy";

export type ActionAccess =
  /** Anyone. Guest forms, sign-in, and links with a one-time token. */
  | { kind: "public" }
  /** Any session, including one waiting for its 2FA step. */
  | { kind: "session" }
  /** A fully signed-in user of any role. */
  | { kind: "active" }
  /** A fully signed-in user with one of these roles. */
  | { kind: "roles"; roles: readonly Role[] };

const PUBLIC: ActionAccess = { kind: "public" };
const SESSION: ActionAccess = { kind: "session" };
const ACTIVE: ActionAccess = { kind: "active" };
const roles = (...r: Role[]): ActionAccess => ({ kind: "roles", roles: r });
const ADMIN = roles("ADMIN");
const OPS = roles("ADMIN", "REPRESENTATIVE");
const PRACTITIONER = roles("PRACTITIONER");
const CUSTOMER = roles("CUSTOMER");

export const ACTION_ACCESS: Readonly<Record<string, ActionAccess>> = {
  // src/app/(public)/book/actions.ts
  bookingStepAction: PUBLIC,
  // src/app/(public)/contact/actions.ts
  sendContactMessageAction: PUBLIC,
  guestDataRequestAction: PUBLIC,
  // src/app/(public)/track/actions.ts (the change and feedback forms also need the tracking grant cookie)
  trackLookupAction: PUBLIC,
  forgetTrackingAction: PUBLIC,
  changeWithGrantAction: PUBLIC,
  feedbackWithGrantAction: PUBLIC,
  // src/app/_actions/auth.ts
  loginAction: PUBLIC,
  signupAction: PUBLIC,
  logoutAction: PUBLIC,
  verifyEmailAction: PUBLIC,
  resendVerificationAction: PUBLIC,
  forgotPasswordAction: PUBLIC,
  resetPasswordAction: PUBLIC,
  acceptInvitationAction: PUBLIC,
  mfaChallengeAction: SESSION,
  confirmEnrolmentAction: SESSION,
  logoutAllAction: ACTIVE,
  changePasswordAction: ACTIVE,
  regenerateRecoveryCodesAction: ACTIVE,
  disableMfaAction: ACTIVE,
  googleStartAction: PUBLIC,
  googleFinishAction: PUBLIC,
  completeGoogleSignupAction: PUBLIC,
  unlinkGoogleAction: CUSTOMER,
  // src/app/_actions/availability.ts (a practitioner only for their own record)
  addRuleAction: roles("PRACTITIONER", "REPRESENTATIVE", "ADMIN"),
  removeRuleAction: roles("PRACTITIONER", "REPRESENTATIVE", "ADMIN"),
  addExceptionAction: roles("PRACTITIONER", "REPRESENTATIVE", "ADMIN"),
  removeExceptionAction: roles("PRACTITIONER", "REPRESENTATIVE", "ADMIN"),
  // src/app/account/actions.ts
  customerChangeAction: CUSTOMER,
  customerFeedbackAction: CUSTOMER,
  accountDataRequestAction: CUSTOMER,
  // src/app/admin/actions.ts
  saveServiceAction: ADMIN,
  setServiceActiveAction: ADMIN,
  saveConcernAction: ADMIN,
  updateSettingsAction: ADMIN,
  waiveChargeAction: ADMIN,
  markContactHandledAction: ADMIN,
  setDataRequestStatusAction: ADMIN,
  anonymiseDataRequestAction: ADMIN,
  withdrawContactAction: ADMIN,
  // src/app/admin/coverage/actions.ts
  addAreaAction: ADMIN,
  setAreaActiveAction: ADMIN,
  previewImportAction: ADMIN,
  confirmImportAction: ADMIN,
  // src/app/admin/practitioners/actions.ts
  createRecordAction: ADMIN,
  updateProfileAction: ADMIN,
  uploadPhotoAction: ADMIN,
  addCredentialAction: ADMIN,
  updateCredentialAction: ADMIN,
  verifyCredentialAction: ADMIN,
  uploadDocumentAction: ADMIN,
  approveServiceAction: ADMIN,
  revokeApprovalAction: ADMIN,
  addPinsAction: ADMIN,
  removePinAction: ADMIN,
  changeStatusAction: ADMIN,
  // src/app/admin/users/actions.ts
  inviteStaffAction: ADMIN,
  changeRoleAction: ADMIN,
  setActiveAction: ADMIN,
  // src/app/ops/actions.ts
  workflowAction: OPS,
  revealContactAction: OPS,
  handleChangeRequestAction: OPS,
  logMessageSentAction: OPS,
  createStaffTaskAction: OPS,
  markStaffTaskDoneAction: OPS,
  revealVisitNotesAction: ADMIN,
  // src/app/practitioner/actions.ts
  startVisitAction: PRACTITIONER,
  completeVisitAction: PRACTITIONER,
  raiseIssueAction: PRACTITIONER,
  addVisitNoteAction: PRACTITIONER,
  // src/app/practitioner/profile/actions.ts
  updateOwnProfileAction: PRACTITIONER,
  uploadOwnPhotoAction: PRACTITIONER,
};

export type ActionDecision = "allow" | "unauthenticated" | "notFound";

/** Decides a server action call from its name and the caller's session. */
export function actionDecision(
  name: string | null,
  session: { role: Role; stage: SessionStage } | null,
): ActionDecision {
  // Own keys only: "toString" and friends are not actions.
  const access = name && Object.hasOwn(ACTION_ACCESS, name) ? ACTION_ACCESS[name] : undefined;
  if (!access) return "notFound";
  switch (access.kind) {
    case "public":
      return "allow";
    case "session":
      return session ? "allow" : "unauthenticated";
    case "active":
      if (!session || session.stage !== "ACTIVE") return "unauthenticated";
      return "allow";
    case "roles":
      if (!session || session.stage !== "ACTIVE") return "unauthenticated";
      return access.roles.includes(session.role) ? "allow" : "notFound";
  }
}

/** Server action ids are hex digests. Anything else is refused outright. */
export function isActionId(value: string | null): value is string {
  return value !== null && /^[0-9a-f]{40,64}$/.test(value);
}
