/**
 * Copy-ready messages for representatives to send by hand (call script,
 * WhatsApp or SMS). There is no automated messaging in v1.
 *
 * Rules (CLAUDE.md): no health information and no full address in any
 * message; never call a request confirmed before it is; never promise an
 * outcome; SOMATRIX is not an emergency service (112). Pure, so the rules are
 * unit tested (messages.test.ts) with every template.
 */
import { TIME_SLOT_LABELS } from "@/lib/bookingStatus";
import { sanitizeText } from "@/lib/validation/text";
import { formatRupees } from "@/lib/utils/money";
import { formatDateLong, formatIst, formatIstTime, istDateString } from "@/lib/utils/time";

export const MESSAGE_TEMPLATES = [
  "REQUEST_RECEIVED",
  "PRACTITIONER_ASSIGNED",
  "CONFIRMED",
  "REMINDER",
  "RESCHEDULED",
  "CANCELLED",
] as const;

export type MessageTemplate = (typeof MESSAGE_TEMPLATES)[number];

export const MESSAGE_TEMPLATE_LABELS: Readonly<Record<MessageTemplate, string>> = Object.freeze({
  REQUEST_RECEIVED: "Request received",
  PRACTITIONER_ASSIGNED: "Practitioner assigned and details",
  CONFIRMED: "Confirmed visit details",
  REMINDER: "Visit reminder",
  RESCHEDULED: "Rescheduled",
  CANCELLED: "Cancelled",
});

/** Only what a message may contain. There is deliberately no field for address or health text. */
export interface MessageFacts {
  /** The name the customer gave for themselves. */
  contactName: string;
  /** SOM-XXXXX-XXXXX */
  reference: string;
  serviceName: string | null;
  preferredDate: string;
  preferredTimeSlot: keyof typeof TIME_SLOT_LABELS;
  practitioner: { displayName: string; credentials: { title: string; issuer: string }[] } | null;
  arrivalWindowStart: Date | null;
  arrivalWindowEnd: Date | null;
  quotedFeePaise: number | null;
  status: string;
  cancellationChargePaise: number;
  rescheduleChargePaise: number;
  /** Public support phone, or null while it is still a placeholder. */
  supportPhone: string | null;
}

/** Which templates make sense for the booking's state (the rest are hidden in the panel). */
export function templatesFor(f: MessageFacts): MessageTemplate[] {
  const out: MessageTemplate[] = ["REQUEST_RECEIVED"];
  if (f.practitioner && f.arrivalWindowStart && f.quotedFeePaise) out.push("PRACTITIONER_ASSIGNED");
  if (f.status === "CONFIRMED") out.push("CONFIRMED", "REMINDER");
  if (f.status === "RESCHEDULED" || f.status === "AVAILABILITY_CHECKED") out.push("RESCHEDULED");
  if (f.status === "CANCELLED") out.push("CANCELLED");
  return out;
}

/**
 * Every value put into a message is made one line of plain text first, so a
 * stored value can never add lines, links or hidden characters to a message
 * a representative copies (Part 10).
 */
function inline(text: string, max = 120): string {
  return sanitizeText(text).slice(0, max);
}

/** The first word of the name, letters and name punctuation only (no links, digits or symbols). */
function firstName(name: string): string {
  const first = inline(name).split(" ")[0] ?? "";
  return first.replace(/[^\p{L}\p{M}.'’-]/gu, "").slice(0, 40);
}

function windowText(f: MessageFacts): string {
  if (!f.arrivalWindowStart || !f.arrivalWindowEnd) return "to be agreed";
  const day = formatDateLong(istDateString(f.arrivalWindowStart));
  return `${day}, between ${formatIstTime(f.arrivalWindowStart)} and ${formatIstTime(f.arrivalWindowEnd)}`;
}

function practitionerText(f: MessageFacts): string {
  const p = f.practitioner;
  if (!p) return "";
  const creds = p.credentials.map((c) => `${inline(c.title)} (${inline(c.issuer)})`).join("; ");
  const name = inline(p.displayName, 80);
  return creds ? `${name}, ${creds}` : name;
}

function contactLine(f: MessageFacts): string {
  return f.supportPhone
    ? `If you have questions, call us on ${f.supportPhone}.`
    : "If you have questions, reply to this message.";
}

const EMERGENCY = "SOMATRIX is not an emergency service. In an emergency, call 112.";

function chargeRules(f: MessageFacts): string {
  return (
    `If you cancel once we have confirmed the visit, a charge of ${formatRupees(f.cancellationChargePaise)} applies. ` +
    `If you change the time once we have confirmed it, a charge of ${formatRupees(f.rescheduleChargePaise)} applies.`
  );
}

/** The text of one message. Plain text, ready to paste. */
export function buildMessage(template: MessageTemplate, f: MessageFacts): string {
  const hello = firstName(f.contactName) ? `Hello ${firstName(f.contactName)},` : "Hello,";
  const ref = `Your request reference is ${f.reference}.`;
  const service = f.serviceName ? inline(f.serviceName, 80) : "a home visit";
  const preferred = `${formatDateLong(f.preferredDate)}, ${TIME_SLOT_LABELS[f.preferredTimeSlot].toLowerCase()}`;
  const lines: string[] = [hello];
  switch (template) {
    case "REQUEST_RECEIVED":
      lines.push(
        `Thank you for asking SOMATRIX for ${service}. We have received your request. It is not confirmed yet.`,
        ref,
        "A SOMATRIX representative will talk to you about your request, check that we can cover your area at your preferred time, and tell you the fee before anything is booked.",
      );
      break;
    case "PRACTITIONER_ASSIGNED":
      lines.push(
        `We have found a verified practitioner for ${service}. The visit is not confirmed until you agree.`,
        `Practitioner: ${practitionerText(f)}.`,
        `Arrival window: ${windowText(f)}.`,
        `Fee: ${f.quotedFeePaise ? formatRupees(f.quotedFeePaise) : "to be agreed"}, travel included. You pay the practitioner after the visit, by cash or UPI.`,
        chargeRules(f),
        "Please tell us if you are happy with this practitioner, the time and the fee.",
        ref,
      );
      break;
    case "CONFIRMED":
      lines.push(
        `Your SOMATRIX home visit for ${service} is confirmed.`,
        `Practitioner: ${practitionerText(f)}.`,
        `Arrival window: ${windowText(f)}.`,
        `Fee: ${f.quotedFeePaise ? formatRupees(f.quotedFeePaise) : "as agreed"}, travel included. Please pay the practitioner after the visit, by cash or UPI.`,
        chargeRules(f),
        "The practitioner will check at the start whether a home visit is suitable.",
        ref,
      );
      break;
    case "REMINDER":
      lines.push(
        `A reminder of your SOMATRIX home visit for ${service}.`,
        `Practitioner: ${f.practitioner ? inline(f.practitioner.displayName, 80) : "as agreed"}.`,
        `Arrival window: ${windowText(f)}.`,
        `Fee: ${f.quotedFeePaise ? formatRupees(f.quotedFeePaise) : "as agreed"}, paid to the practitioner after the visit.`,
        ref,
      );
      break;
    case "RESCHEDULED":
      lines.push(
        `Your SOMATRIX request for ${service} has been moved to a new time.`,
        `New preferred time: ${preferred}.`,
        "We will confirm the practitioner and the arrival window with you again before the visit.",
        ref,
      );
      break;
    case "CANCELLED":
      lines.push(
        `Your SOMATRIX request for ${service} has been cancelled.`,
        ref,
        "If you would like a visit another time, you are welcome to send a new request.",
      );
      break;
  }
  lines.push(contactLine(f), EMERGENCY, "SOMATRIX");
  return lines.join("\n");
}

/** For the CommunicationLog note: which template was sent, never the text itself. */
export function sentNote(template: MessageTemplate, at: Date): string {
  return `Sent message: ${MESSAGE_TEMPLATE_LABELS[template]} (${formatIst(at)})`;
}
