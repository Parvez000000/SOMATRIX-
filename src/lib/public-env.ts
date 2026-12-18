/**
 * Browser-safe configuration. Only NEXT_PUBLIC_ values belong here.
 *
 * Next.js inlines `process.env.NEXT_PUBLIC_*` at build time only when each
 * variable is referenced by its full literal name, so do not loop over
 * process.env here. Never import `@/lib/env` from this file.
 *
 * Strict "required in production" checks for these values run on the server
 * in `@/lib/env` at startup; here they are optional so a missing value never
 * crashes a page in the browser. Callers must handle `undefined`.
 */
import { z } from "zod";

const publicSchema = z.object({
  NEXT_PUBLIC_SITE_NAME: z.string().min(1).default("SOMATRIX"),
  NEXT_PUBLIC_SUPPORT_PHONE: z.string().min(1).optional(),
  NEXT_PUBLIC_SUPPORT_EMAIL: z.string().min(1).optional(),
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: z.string().min(1).optional(),
  NEXT_PUBLIC_WHATSAPP_NUMBER: z.string().min(1).optional(),
});

export type PublicEnv = z.output<typeof publicSchema>;

const blankToUndefined = (v: string | undefined) => (v && v.trim() !== "" ? v.trim() : undefined);

export const publicEnv: PublicEnv = Object.freeze(
  publicSchema.parse({
    NEXT_PUBLIC_SITE_NAME: blankToUndefined(process.env.NEXT_PUBLIC_SITE_NAME),
    NEXT_PUBLIC_SUPPORT_PHONE: blankToUndefined(process.env.NEXT_PUBLIC_SUPPORT_PHONE),
    NEXT_PUBLIC_SUPPORT_EMAIL: blankToUndefined(process.env.NEXT_PUBLIC_SUPPORT_EMAIL),
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: blankToUndefined(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY),
    NEXT_PUBLIC_WHATSAPP_NUMBER: blankToUndefined(process.env.NEXT_PUBLIC_WHATSAPP_NUMBER),
  }),
);
