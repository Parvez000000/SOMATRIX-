import { Notice } from "@/components/ui/Notice";

/**
 * "If this is urgent, call 112" with a few examples. Shown on the booking
 * form and the request received page. NEEDS CLINICAL REVIEW.
 */
export function UrgentHelp({ className }: { className?: string }) {
  return (
    <Notice tone="important" title="If this is urgent, call 112" className={className}>
      <p>
        SOMATRIX is not an emergency service and cannot send help quickly. Call{" "}
        <a href="tel:112" className="font-bold text-sage-700 underline">
          112
        </a>{" "}
        straight away if someone has, for example:
      </p>
      <ul className="list-disc space-y-1 pl-6 marker:text-clay-600">
        <li>chest pain or tightness</li>
        <li>trouble breathing</li>
        <li>fainted, or cannot be woken</li>
        <li>heavy bleeding that does not stop</li>
        <li>a head injury or a bad fall</li>
        <li>sudden weakness of the face, arm or leg, or trouble speaking</li>
      </ul>
      <p className="text-sm text-muted">
        NEEDS CLINICAL REVIEW: these examples must be checked by a clinician before launch.
      </p>
    </Notice>
  );
}
