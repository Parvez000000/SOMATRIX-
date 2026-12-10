/**
 * Upload checks by file CONTENT (magic bytes), never by the name or the type
 * the browser claims. Pure, so it is unit tested.
 */

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

export type FileKind = "pdf" | "jpg" | "png";

export const CONTENT_TYPES: Record<FileKind, string> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  png: "image/png",
};

const startsWith = (bytes: Uint8Array, sig: readonly number[], offset = 0) =>
  bytes.length >= offset + sig.length && sig.every((b, i) => bytes[offset + i] === b);

const PDF = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const PNG_IHDR = [0x49, 0x48, 0x44, 0x52]; // first chunk must be IHDR
const JPEG = [0xff, 0xd8, 0xff];

/** The real type of the bytes, or null when it is not an allowed type. */
export function detectFileKind(bytes: Uint8Array): FileKind | null {
  if (startsWith(bytes, PDF)) return "pdf";
  if (startsWith(bytes, PNG) && startsWith(bytes, PNG_IHDR, 12)) return "png";
  if (startsWith(bytes, JPEG)) return "jpg";
  return null;
}

const EXTENSIONS: Record<FileKind, readonly string[]> = {
  pdf: ["pdf"],
  jpg: ["jpg", "jpeg"],
  png: ["png"],
};

export type UploadCheck =
  { ok: true; kind: FileKind; contentType: string } | { ok: false; message: string };

/**
 * Checks an upload. The content must be one of `allowed`, and the claimed
 * type and file extension (when given) must agree with the content, so a
 * file dressed up as something else is refused.
 */
export function checkUpload(
  file: { bytes: Uint8Array; name?: string; claimedType?: string },
  allowed: readonly FileKind[],
): UploadCheck {
  const label = allowed.map((k) => k.toUpperCase()).join(", ");
  if (file.bytes.length === 0) return { ok: false, message: "The file is empty." };
  if (file.bytes.length > MAX_UPLOAD_BYTES) {
    return { ok: false, message: "The file is larger than 5 MB." };
  }
  const kind = detectFileKind(file.bytes);
  if (!kind || !allowed.includes(kind)) {
    return { ok: false, message: `Only ${label} files are accepted.` };
  }
  const claimed = file.claimedType?.toLowerCase().trim();
  if (claimed && claimed !== "application/octet-stream" && claimed !== CONTENT_TYPES[kind]) {
    return { ok: false, message: `The file's contents do not match its type. Only ${label}.` };
  }
  const ext = file.name?.toLowerCase().match(/\.([a-z0-9]{1,8})$/)?.[1];
  if (file.name && (!ext || !EXTENSIONS[kind].includes(ext))) {
    return { ok: false, message: `The file's contents do not match its name. Only ${label}.` };
  }
  return { ok: true, kind, contentType: CONTENT_TYPES[kind] };
}
