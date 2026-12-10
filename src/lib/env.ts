/**
 * Server environment. The ONLY place server code reads process.env.
 *
 * `server-only` makes the build fail if a Client Component (or anything it
 * imports) pulls this file into the browser bundle, so secrets cannot leak
 * to the client. Browser-safe values live in `@/lib/public-env`.
 */
import "server-only";

import { parseServerEnv, type ServerEnv } from "./env.schema";

export type { ServerEnv };
export { parseOldKeys } from "./env.schema";

/** Validated once, when the module is first loaded (at server start via src/instrumentation.ts). */
export const env: ServerEnv = parseServerEnv(process.env);
