import { useQuery } from "@tanstack/react-query";
import { useDataProvider } from "ra-core";

import type { CrmDataProvider } from "../providers/types";
import { useConfigurationContext } from "../root/ConfigurationContext";
import { stageDirection } from "./boardLayout";
import { buildStageSummary } from "./stageSummary";

/**
 * A line of numbers over the board: how many deals sit in every stage and for what amount, so that a manager
 * sees at once where the funnel is stuck. Minimal on purpose: a label, a count, an amount.
 */
export const StageSummary = () => {
  const dataProvider = useDataProvider<CrmDataProvider>();
  const { dealStages, currency } = useConfigurationContext();
  // The key starts with "deals": every change of a deal on the board refreshes the numbers too
  const { data: rows = [] } = useQuery({
    queryKey: ["deals", "stage_summary"],
    queryFn: () => dataProvider.getStageSummary(),
    refetchInterval: 30000,
    retry: false,
  });
  const items = buildStageSummary(rows, dealStages);

  return (
    <ul
      aria-label="summary"
      className="mb-3 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:thin]"
    >
      {items.map((item) => (
        <li
          key={item.stage}
          data-direction={stageDirection(item.stage)}
          className={`flex min-w-28 shrink-0 flex-col rounded-lg border border-[var(--dir-border)] bg-[var(--dir-bg)] px-3 py-1.5 ${
            item.count === 0 ? "opacity-60" : ""
          }`}
        >
          <span className="truncate text-xs text-[var(--dir-ink)]">
            {item.label}
          </span>
          <span className="flex items-baseline gap-2">
            <span className="text-lg font-semibold leading-tight">
              {item.count}
            </span>
            <span className="text-xs text-muted-foreground">
              {item.amount > 0
                ? item.amount.toLocaleString("ru-RU", {
                    notation: "compact",
                    style: "currency",
                    currency,
                    maximumFractionDigits: 1,
                  })
                : ""}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
};
