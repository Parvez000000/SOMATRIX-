"use client";

import { Button } from "@/components/ui/Button";

/** Opens the browser's print dialog (used on receipts). */
export function PrintButton() {
  return (
    <Button type="button" onClick={() => window.print()}>
      Print this receipt
    </Button>
  );
}
