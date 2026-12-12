/**
 * Part 9: when a receipt exists. Pure, so it is unit tested and shared by
 * tracking (to show the link) and the receipt itself.
 */
interface CompletedFacts {
  status: string;
  visitOutcome: string | null;
  payment: { amountPaise: number; method: string | null; collectedAt: Date | null } | null;
}

/** Only a Completed visit where the service was provided and a payment was recorded. */
export function receiptAvailable(b: CompletedFacts): boolean {
  return (
    b.status === "COMPLETED" &&
    b.visitOutcome === "SERVICE_PROVIDED" &&
    b.payment !== null &&
    b.payment.amountPaise > 0 &&
    b.payment.method !== null &&
    b.payment.collectedAt !== null
  );
}
