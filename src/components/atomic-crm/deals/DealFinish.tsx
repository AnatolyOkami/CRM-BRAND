import { CheckCircle2, Circle } from "lucide-react";
import { useGetList, useGetOne, useTranslate } from "ra-core";
import { Button } from "@/components/ui/button";

import type { Deal, DealFinanceRow, ProductionOrder } from "../types";
import { canFinishDeal, getFinishChecks } from "./dealFinish";
import { useDealBoardCommands } from "./useDealBoardCommands";

/**
 * The finish of the order. Only the manager finishes it, and only when the workshops are done, the deal is paid
 * in full, what is mounted is mounted and what is picked up is handed over (the server checks the same).
 */
export const DealFinish = ({ deal }: { deal: Deal }) => {
  const translate = useTranslate();
  const commands = useDealBoardCommands();
  const { data: orders = [] } = useGetList<ProductionOrder>(
    "production_orders",
    {
      filter: { deal_id: deal.id },
      pagination: { page: 1, perPage: 100 },
      sort: { field: "id", order: "ASC" },
    },
  );
  const { data: finance } = useGetOne<DealFinanceRow>("deals_finance", {
    id: deal.id,
  });

  if (deal.archived_at || deal.stage === "lost") return null;
  if (deal.stage === "won") {
    return (
      <p className="flex items-center gap-2 text-sm font-medium text-emerald-700 dark:text-emerald-300">
        <CheckCircle2 className="h-4 w-4" />
        {translate("crm.finish.done")}
      </p>
    );
  }
  if (orders.length === 0) return null;

  const checks = getFinishChecks(deal, orders, finance).filter(
    (check) => check.applies,
  );
  const labels = {
    cut_ready: "crm.finish.cut_ready",
    paid: "crm.finish.paid",
    installed: "crm.finish.installed",
    handed_over: "crm.finish.handed_over",
  } as const;

  return (
    <section
      aria-label={translate("crm.finish.title")}
      className="flex flex-col gap-2"
    >
      <h3 className="text-sm font-semibold">{translate("crm.finish.title")}</h3>
      <ul className="flex flex-col gap-1 text-sm">
        {checks.map((check) => (
          <li key={check.id} className="flex items-center gap-2">
            {check.done ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            ) : (
              <Circle className="h-4 w-4 text-muted-foreground" />
            )}
            <span className={check.done ? "" : "text-muted-foreground"}>
              {translate(
                check.id === "paid" && finance?.amount == null
                  ? "crm.finish.amount_missing"
                  : labels[check.id],
              )}
            </span>
          </li>
        ))}
      </ul>
      <Button
        size="sm"
        className="self-start"
        disabled={commands.busy || !canFinishDeal(checks)}
        onClick={() => commands.moveDeal(deal, "won")}
      >
        {translate("crm.finish.button")}
      </Button>
    </section>
  );
};
