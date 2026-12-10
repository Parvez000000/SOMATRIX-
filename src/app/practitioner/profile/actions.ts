"use server";

/** A practitioner's own profile: bio, display consent and photo only. */
import { revalidatePath } from "next/cache";

import type { FormState } from "@/server/auth/formState";
import { runFormAction } from "@/server/auth/runAction";
import { ownPractitionerId } from "@/server/repositories/availability";
import {
  updateOwnPractitionerProfile,
  uploadPractitionerPhoto,
} from "@/server/repositories/practitioners";
import { NotFoundError } from "@/server/errors";

const ROLES = ["PRACTITIONER"] as const;

export async function updateOwnProfileAction(_p: FormState, form: FormData): Promise<FormState> {
  return runFormAction(
    form,
    { roles: ROLES, fields: ["bio", "displayConsent"], echo: ["bio", "displayConsent"] },
    async (a, input, ctx) => {
      await updateOwnPractitionerProfile(a, input, ctx);
      revalidatePath("/practitioner/profile");
      return "Saved.";
    },
  );
}

export async function uploadOwnPhotoAction(_p: FormState, form: FormData): Promise<FormState> {
  return runFormAction(
    form,
    { roles: ROLES, fields: [], file: "file" },
    async (a, _input, ctx, file) => {
      // The id comes from the session, never from the form.
      const id = await ownPractitionerId(a);
      if (!id) throw new NotFoundError();
      await uploadPractitionerPhoto(a, id, file, ctx);
      revalidatePath("/practitioner/profile");
      return "Photo saved.";
    },
  );
}
