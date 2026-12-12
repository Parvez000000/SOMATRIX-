import Image from "next/image";

import { safeImageSrc } from "@/lib/security/safeUrl";
import { cx } from "./cx";
import { PHOTO_SLOTS, type PhotoSlotDef, type PhotoSlotName } from "./photoSlots";

const ASPECT: Record<PhotoSlotDef["aspect"], string> = {
  "4/3": "aspect-[4/3]",
  "3/4": "aspect-[3/4]",
  "1/1": "aspect-square",
  "16/9": "aspect-video",
};

/**
 * A named place for a real photograph. Until the founders add a consented
 * photo, it shows a soft framed placeholder that says "Photo to be added".
 * Slots are defined in photoSlots.ts and listed in docs/PLACEHOLDERS.md.
 */
export function PhotoSlot({
  name,
  className,
  tone = "sage",
  sizes = "(min-width: 768px) 40vw, 100vw",
}: {
  name: PhotoSlotName;
  className?: string;
  tone?: "sage" | "clay" | "sky";
  sizes?: string;
}) {
  const slot: PhotoSlotDef = PHOTO_SLOTS[name];
  const src = safeImageSrc(slot.src);
  if (src) {
    return (
      <figure
        className={cx(
          "overflow-hidden rounded-lg border border-line",
          ASPECT[slot.aspect],
          className,
        )}
      >
        <Image src={src} alt={slot.alt} fill sizes={sizes} className="object-cover" />
      </figure>
    );
  }
  const fill =
    tone === "clay" ? "fill-clay-100" : tone === "sky" ? "fill-sky-100" : "fill-sage-100";
  return (
    <figure
      data-photo-slot={name}
      className={cx(
        "relative flex flex-col overflow-hidden rounded-lg border border-dashed border-field-border/60 bg-paper p-3",
        className,
      )}
    >
      <div
        className={cx("relative w-full overflow-hidden rounded-sm bg-cream", ASPECT[slot.aspect])}
      >
        <svg
          viewBox="0 0 400 300"
          preserveAspectRatio="xMidYMid slice"
          aria-hidden="true"
          focusable="false"
          className="absolute inset-0 size-full"
        >
          <path
            className={fill}
            d="M62 214c-31-41-17-108 30-139 46-31 98-6 147-17 49-11 92-36 122 1 31 38 11 103-21 139-33 36-82 55-137 52-55-3-110 5-141-36Z"
          />
          <path
            className="fill-none stroke-sage-600/40"
            strokeWidth="1.5"
            strokeLinecap="round"
            d="M120 196c28-22 56-34 84-28s47 30 76 24M150 120c10-8 22-11 34-8"
          />
          <circle className="fill-clay-600/25" cx="300" cy="86" r="18" />
        </svg>
      </div>
      <figcaption className="flex items-baseline justify-between gap-3 px-1 pt-2.5 text-sm text-muted">
        {/* launch-content-allow: photo-placeholder (shown only for a slot without a photo; the gate checks photoSlots.ts) */}
        <span className="font-semibold">Photo to be added</span>
        <span className="sr-only">: {slot.alt}</span>
      </figcaption>
    </figure>
  );
}
