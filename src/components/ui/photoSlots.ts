/**
 * Every place a real photograph will go. Founders drop in consented photos by
 * setting `src` (a file under /public/photos). Each slot is listed in
 * docs/PLACEHOLDERS.md (a unit test keeps the two in step). Never use stock
 * faces or AI-generated people.
 */
export interface PhotoSlotDef {
  /** Page where the slot appears. */
  page: string;
  /** Alt text for the real photo. */
  alt: string;
  /** What photo is needed, for the founders. */
  needed: string;
  /** Width / height. */
  aspect: "4/3" | "3/4" | "1/1" | "16/9";
  /** Path under /public once a real, consented photo exists. */
  src: string | null;
}

export const PHOTO_SLOTS = {
  "home-visit": {
    page: "Home",
    alt: "A SOMATRIX physiotherapist working with a client in the client's living room",
    needed:
      "A real home visit in progress: a practitioner and a client (with written consent from both), natural light, an ordinary Delhi home.",
    aspect: "4/3",
    src: null,
  },
  "practitioner-checks": {
    page: "Home",
    alt: "A SOMATRIX practitioner at a client's front door, showing their identity card",
    needed:
      "A practitioner arriving at a home and showing their SOMATRIX identity card (with the practitioner's consent).",
    aspect: "4/3",
    src: null,
  },
  "how-it-works-call": {
    page: "How it works",
    alt: "A member of the SOMATRIX team on a phone call at a desk",
    needed: "A team member on a call with a customer (team member's consent; no customer visible).",
    aspect: "4/3",
    src: null,
  },
  founders: {
    page: "About",
    alt: "Bhavesh Kumar and Parvez Musharaff, founders of SOMATRIX",
    needed: "A natural photo of the two founders together (their consent).",
    aspect: "4/3",
    src: null,
  },
} as const satisfies Record<string, PhotoSlotDef>;

export type PhotoSlotName = keyof typeof PHOTO_SLOTS;
