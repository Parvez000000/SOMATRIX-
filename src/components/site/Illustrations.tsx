/**
 * Calm, hand-drawn-looking line illustrations in the palette. Decorative only
 * (aria-hidden). No people.
 */
export function DoorwayIllustration({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 220 150" aria-hidden="true" focusable="false" className={className}>
      <path
        className="fill-paper"
        d="M24 132c-8-30 4-64 30-82 27-19 55-12 82-22 27-9 58-13 70 14 12 26 4 64-10 85-6 9-170 23-172 5Z"
      />
      <path
        className="fill-none stroke-sage-600"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M58 132V76l34-27 34 27v56M80 132v-30c0-6 5-11 12-11s12 5 12 11v30"
      />
      <path
        className="fill-none stroke-sage-600"
        strokeWidth="1.6"
        strokeLinecap="round"
        d="M40 132.5h142"
      />
      <circle className="fill-clay-600" cx="99" cy="114" r="1.8" />
      <path
        className="fill-none stroke-clay-600"
        strokeWidth="1.6"
        strokeLinecap="round"
        d="M150 132c0-14 1-25 8-35M158 97c6-2 10-7 11-13-6 1-10 6-11 13Zm-4 13c-5-3-9-7-10-13 6 1 9 6 10 13Z"
      />
      <path
        className="fill-none stroke-clay-600/60"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeDasharray="1 7"
        d="M28 145c22-6 44-8 64-8"
      />
    </svg>
  );
}

/** A soft winding path, used behind the "how it works" steps on wide screens. */
export function PathLine({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 40 400"
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <path
        className="fill-none stroke-clay-600/50"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeDasharray="2 8"
        d="M20 0c14 50-14 90 0 140s-14 90 0 130 14 90 0 130"
      />
    </svg>
  );
}
