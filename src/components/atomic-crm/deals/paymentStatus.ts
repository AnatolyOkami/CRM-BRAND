export type PaymentStatus =
  "unknown" | "unpaid" | "partial" | "paid" | "overpaid";

/**
 * The state of the payment of a deal. The sum of the payments minus the refunds decides it; the price
 * of the deal may be unknown, then no state of the payment can be confirmed.
 */
export const getPaymentStatus = (
  amount: number | null | undefined,
  paid: number,
): PaymentStatus => {
  if (amount == null) return "unknown";
  if (paid <= 0) return "unpaid";
  if (paid < amount) return "partial";
  return paid > amount ? "overpaid" : "paid";
};

/** Soft tones of the payment badges: rose, amber, green, blue; the unknown price is grey. */
export const PAYMENT_BADGE_CLASSES: Record<PaymentStatus, string> = {
  unknown: "bg-muted text-muted-foreground border-transparent",
  unpaid:
    "bg-rose-100 text-rose-900 border-rose-200 dark:bg-rose-950 dark:text-rose-200 dark:border-rose-900",
  partial:
    "bg-amber-100 text-amber-900 border-amber-200 dark:bg-amber-950 dark:text-amber-200 dark:border-amber-900",
  paid: "bg-emerald-100 text-emerald-900 border-emerald-200 dark:bg-emerald-950 dark:text-emerald-200 dark:border-emerald-900",
  overpaid:
    "bg-sky-100 text-sky-900 border-sky-200 dark:bg-sky-950 dark:text-sky-200 dark:border-sky-900",
};
