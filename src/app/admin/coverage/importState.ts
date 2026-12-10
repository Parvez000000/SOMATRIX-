import type { CoverageImportPreviewDTO } from "@/server/repositories/coverage";

/** State of the two-step CSV import (preview, then confirm). */
export interface ImportState {
  status: "idle" | "preview" | "done" | "error";
  message?: string;
  requestId?: string;
  preview?: CoverageImportPreviewDTO;
  /** The previewed file, posted again on confirm and re-validated on the server. */
  csv?: string;
}

export const IMPORT_IDLE: ImportState = { status: "idle" };
