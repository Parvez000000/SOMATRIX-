/** Email header checks, pure so they are unit tested (emailHeaders.test.ts). */
/** A message refused before sending because a header field is unsafe. */
export class UnsafeEmailError extends Error {
  constructor(field: "to" | "subject") {
    super(`Unsafe email ${field}`);
    this.name = "UnsafeEmailError";
  }
}

// One address, no display name, no spaces, line breaks, commas or angle brackets.
const SINGLE_ADDRESS = /^[^\s@,;<>()"\\]{1,64}@[^\s@,;<>()"\\]{1,190}\.[A-Za-z]{2,63}$/;
// Line breaks (header injection), other control characters, bidi controls.
const HEADER_UNSAFE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/;

/**
 * Email header injection guard (Part 10). Resend takes JSON, so a line break
 * cannot add a header there, but every message is still checked here so no
 * provider (or a future SMTP adapter) ever receives a recipient or subject
 * with a line break, a second address or a control character.
 */
export function assertSafeEmailHeaders(message: { to: string; subject: string }): void {
  if (message.to.length > 254 || !SINGLE_ADDRESS.test(message.to)) {
    throw new UnsafeEmailError("to");
  }
  if (message.subject.length > 200 || HEADER_UNSAFE.test(message.subject)) {
    throw new UnsafeEmailError("subject");
  }
}
