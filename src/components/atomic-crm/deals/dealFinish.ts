import type { Deal, DealFinanceRow, ProductionOrder } from "../types";

export type FinishCheck = {
  id: "cut_ready" | "paid" | "installed" | "handed_over";
  done: boolean;
  /** The check shows up only when it applies to the deal (a deal of pickup tasks has no installation) */
  applies: boolean;
};

/**
 * What has to be done before the manager finishes the order: the workshops are done, the deal is paid in
 * full, what is mounted is mounted and what is picked up is handed over. The server checks the same rules
 * on every change of the stage; this list only tells the manager what is left.
 */
export const getFinishChecks = (
  deal: Pick<Deal, "install_status">,
  orders: Pick<ProductionOrder, "stage" | "delivery" | "handed_over_at">[],
  finance: Pick<DealFinanceRow, "amount" | "balance"> | undefined,
): FinishCheck[] => {
  const mounted = orders.filter((order) => order.delivery !== "pickup");
  const pickups = orders.filter((order) => order.delivery === "pickup");
  return [
    {
      id: "cut_ready",
      applies: true,
      done:
        orders.length > 0 && orders.every((order) => order.stage === "ready"),
    },
    {
      id: "paid",
      applies: true,
      done:
        finance != null &&
        finance.amount != null &&
        finance.balance != null &&
        finance.balance <= 0,
    },
    {
      id: "installed",
      applies: mounted.length > 0,
      done: deal.install_status === "done",
    },
    {
      id: "handed_over",
      applies: pickups.length > 0,
      done: pickups.every((order) => order.handed_over_at != null),
    },
  ];
};

/** The order can be finished when every check that applies is done. */
export const canFinishDeal = (checks: FinishCheck[]) =>
  checks.filter((check) => check.applies).every((check) => check.done);
