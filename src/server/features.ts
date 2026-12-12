/**
 * Feature flags read from the validated server env. Kept behind an object so
 * tests can switch a flag on or off for one test.
 */
import "server-only";

import { env } from "@/lib/env";

export const features = {
  /** VISIT_NOTES_ENABLED: practitioners may write short encrypted visit notes. Default off. */
  visitNotesEnabled(): boolean {
    return env.VISIT_NOTES_ENABLED === true;
  },
};
