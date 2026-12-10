"use server";

/**
 * ADMIN-only practitioner record actions. Each runs: CSRF check ->
 * authenticate -> authorize (`can`, in the repository) -> strict validation
 * -> act -> audit log (in the repository).
 */
import { revalidatePath } from "next/cache";

import type { FormState } from "@/server/auth/formState";
import { runFormAction } from "@/server/auth/runAction";
import {
  addCredential,
  addCredentialDocument,
  addPractitionerPinCodes,
  approveService,
  changePractitionerStatus,
  createPractitionerProfile,
  removePractitionerPinCode,
  revokeServiceApproval,
  updateCredential,
  updatePractitionerProfile,
  uploadPractitionerPhoto,
  verifyCredential,
} from "@/server/repositories/practitioners";

const ADMIN = ["ADMIN"] as const;
const CREDENTIAL_FIELDS = [
  "type",
  "title",
  "issuer",
  "number",
  "issuedAt",
  "expiresAt",
  "isRequired",
  "showToCustomers",
] as const;

function refresh(): void {
  revalidatePath("/admin/practitioners");
  revalidatePath("/admin/practitioners/[id]", "page");
}

export async function createRecordAction(_p: FormState, form: FormData): Promise<FormState> {
  return runFormAction(
    form,
    { roles: ADMIN, fields: ["userId", "displayName"] },
    async (a, input, ctx) => {
      await createPractitionerProfile(a, input, ctx);
      refresh();
      return "Record started. Open it to add credentials.";
    },
  );
}

export async function updateProfileAction(_p: FormState, form: FormData): Promise<FormState> {
  return runFormAction(
    form,
    {
      roles: ADMIN,
      fields: ["practitionerId", "displayName", "bio", "displayConsent"],
      echo: ["displayName", "bio", "displayConsent"],
    },
    async (a, input, ctx) => {
      await updatePractitionerProfile(a, input, ctx);
      refresh();
      return "Profile saved.";
    },
  );
}

export async function uploadPhotoAction(_p: FormState, form: FormData): Promise<FormState> {
  return runFormAction(
    form,
    { roles: ADMIN, fields: ["practitionerId"], file: "file" },
    async (a, input, ctx, file) => {
      await uploadPractitionerPhoto(a, input.practitionerId, file, ctx);
      refresh();
      return "Photo saved.";
    },
  );
}

export async function addCredentialAction(_p: FormState, form: FormData): Promise<FormState> {
  return runFormAction(
    form,
    {
      roles: ADMIN,
      fields: ["practitionerId", ...CREDENTIAL_FIELDS],
      echo: [...CREDENTIAL_FIELDS],
    },
    async (a, input, ctx) => {
      await addCredential(a, input, ctx);
      refresh();
      return "Credential added. It is not verified yet.";
    },
  );
}

export async function updateCredentialAction(_p: FormState, form: FormData): Promise<FormState> {
  return runFormAction(
    form,
    { roles: ADMIN, fields: ["credentialId", ...CREDENTIAL_FIELDS] },
    async (a, input, ctx) => {
      const { verificationCleared } = await updateCredential(a, input, ctx);
      refresh();
      return verificationCleared
        ? "Saved. The details changed, so the credential must be verified again."
        : "Saved.";
    },
  );
}

export async function verifyCredentialAction(_p: FormState, form: FormData): Promise<FormState> {
  return runFormAction(form, { roles: ADMIN, fields: ["credentialId"] }, async (a, input, ctx) => {
    await verifyCredential(a, input, ctx);
    refresh();
    return "Credential marked as verified.";
  });
}

export async function uploadDocumentAction(_p: FormState, form: FormData): Promise<FormState> {
  return runFormAction(
    form,
    { roles: ADMIN, fields: ["credentialId"], file: "file" },
    async (a, input, ctx, file) => {
      await addCredentialDocument(a, input.credentialId, file, ctx);
      refresh();
      return "Document uploaded.";
    },
  );
}

export async function approveServiceAction(_p: FormState, form: FormData): Promise<FormState> {
  return runFormAction(
    form,
    { roles: ADMIN, fields: ["practitionerId", "serviceId", "scopeNotes"], echo: ["scopeNotes"] },
    async (a, input, ctx) => {
      await approveService(a, input, ctx);
      refresh();
      return "Approved for the service.";
    },
  );
}

export async function revokeApprovalAction(_p: FormState, form: FormData): Promise<FormState> {
  return runFormAction(form, { roles: ADMIN, fields: ["approvalId"] }, async (a, input, ctx) => {
    await revokeServiceApproval(a, input.approvalId, ctx);
    refresh();
    return "Approval revoked.";
  });
}

export async function addPinsAction(_p: FormState, form: FormData): Promise<FormState> {
  return runFormAction(
    form,
    { roles: ADMIN, fields: ["practitionerId", "pinCodes"], echo: ["pinCodes"] },
    async (a, input, ctx) => {
      const { added } = await addPractitionerPinCodes(a, input, ctx);
      refresh();
      return `${added} pin ${added === 1 ? "code" : "codes"} added.`;
    },
  );
}

export async function removePinAction(_p: FormState, form: FormData): Promise<FormState> {
  return runFormAction(
    form,
    { roles: ADMIN, fields: ["practitionerId", "pinCode"] },
    async (a, input, ctx) => {
      await removePractitionerPinCode(a, input, ctx);
      refresh();
      return "Pin code removed.";
    },
  );
}

export async function changeStatusAction(_p: FormState, form: FormData): Promise<FormState> {
  return runFormAction(
    form,
    { roles: ADMIN, fields: ["practitionerId", "status", "totpCode"] },
    async (a, input, ctx) => {
      await changePractitionerStatus(a, input, ctx);
      refresh();
      return "Status changed.";
    },
  );
}
