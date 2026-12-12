/**
 * URL checks for anything that ends up in an href, src or redirect (Part 10).
 * Pure, so they are unit tested with the attack corpus (safeUrl.test.ts).
 *
 *  - `isSafeInternalPath`: a same-site path such as "/account/requests/<uuid>".
 *    Rejects "//host", "/\host", schemes, back-slashes, control characters,
 *    encoded slashes and anything over 200 characters. Used for redirect
 *    targets such as the login `next` parameter.
 *  - `safeHref`: what a link may point to: an internal path, a fragment,
 *    https, a tel: number or a mailto: address. Anything else (javascript:,
 *    data:, vbscript:, http:, protocol-relative) becomes "#".
 *  - `safeImageSrc`: an internal path or https only.
 */

const MAX = 2048;

/** Same-site relative path: "/", letters, digits and - _ . / ~ only, optional simple query. */
const INTERNAL_PATH = /^\/(?![/\\])[A-Za-z0-9\-._~/]*(\?[A-Za-z0-9\-._~=&%]*)?$/;

export function isSafeInternalPath(value: unknown, maxLength = 200): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length > maxLength) return false;
  if (!INTERNAL_PATH.test(value)) return false;
  // No "." or ".." segments in the path. (Percent signs are allowed only in the query.)
  const path = value.split("?")[0]!;
  if (/(^|\/)\.\.?(\/|$)/.test(path)) return false;
  return true;
}

const TEL = /^tel:\+?[0-9]{6,15}$/;
const MAILTO = /^mailto:[^\s@<>"'`:/\\]+@[^\s@<>"'`:/\\]+\.[A-Za-z]{2,63}$/;

function isHttpsUrl(value: string): boolean {
  if (!/^https:\/\//i.test(value)) return false;
  try {
    const u = new URL(value);
    return u.protocol === "https:" && u.username === "" && u.password === "" && u.hostname !== "";
  } catch {
    return false;
  }
}

export function safeHref(value: unknown): string {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX) return "#";
  if (/[\u0000- \u007f-\u009f]/.test(value)) return "#";
  if (value.startsWith("#") && /^#[A-Za-z0-9\-_]*$/.test(value)) return value;
  if (isSafeInternalPath(value, MAX)) return value;
  if (TEL.test(value) || MAILTO.test(value)) return value;
  if (isHttpsUrl(value)) return value;
  return "#";
}

export function safeImageSrc(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX) return null;
  if (/[\u0000- \u007f-\u009f]/.test(value)) return null;
  if (isSafeInternalPath(value, MAX) || isHttpsUrl(value)) return value;
  return null;
}

/** A tel: link for a stored E.164 number (digits and a leading + only). */
export function telHref(e164: string): string {
  const digits = e164.replace(/[^+\d]/g, "").replace(/(?!^)\+/g, "");
  return TEL.test(`tel:${digits}`) ? `tel:${digits}` : "#";
}
