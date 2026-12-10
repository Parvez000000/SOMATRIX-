/** Turns the change-request form's strings into the object the strict schema checks. Pure. */
export const CHANGE_FORM_FIELDS = ["type", "newDate", "newTimeSlot"] as const;

export function toChangeRequestInput(input: Record<string, string>): Record<string, string> {
  if (input.type !== "RESCHEDULE") return { type: input.type ?? "" };
  const out: Record<string, string> = { type: "RESCHEDULE" };
  if (input.newDate) out.newDate = input.newDate;
  if (input.newTimeSlot) out.newTimeSlot = input.newTimeSlot;
  return out;
}

export function changeRequestSentMessage(chargeText: string | null): string {
  return (
    "Your request has been sent. A SOMATRIX representative will contact you and make the change." +
    (chargeText ? ` A charge of ${chargeText} may apply, as shown before you sent it.` : "")
  );
}
