/**
 * The app's field cipher, built from FIELD_ENCRYPTION_KEY / _KEY_ID and the
 * optional FIELD_ENCRYPTION_OLD_KEYS. Server only.
 */
import "server-only";

import { env, parseOldKeys } from "@/lib/env";

import { createFieldCipher, type FieldCipher } from "./crypto";

export const fieldCipher: FieldCipher = createFieldCipher({
  current: {
    id: env.FIELD_ENCRYPTION_KEY_ID,
    key: Buffer.from(env.FIELD_ENCRYPTION_KEY, "base64"),
  },
  old: env.FIELD_ENCRYPTION_OLD_KEYS ? (parseOldKeys(env.FIELD_ENCRYPTION_OLD_KEYS) ?? []) : [],
});
