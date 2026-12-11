import { useQuery } from "@tanstack/react-query";
import {
  useDataProvider,
  useGetIdentity,
  useGetList,
  useTranslate,
} from "ra-core";

import { canSeeInstallation } from "../providers/commons/canAccess";
import type { CrmDataProvider } from "../providers/types";
import { useConfigurationContext } from "../root/ConfigurationContext";
import type { ProductionOrder } from "../types";
import { scrollBoardTo } from "./boardScroll";
import { stageDirection } from "./boardLayout";
import { buildStageSummary } from "./stageSummary";

const WORKSHOPS = [
  { shop: "typography", labelKey: "crm.board.groups.typography" },
  { shop: "wide-format", labelKey: "crm.board.groups.wide_format" },
  { shop: "signs", labelKey: "crm.board.groups.signs" },
] as const;

const chipClass =
  "flex min-w-28 shrink-0 cursor-pointer flex-col rounded-lg border border-[var(--dir-border)] bg-[var(--dir-bg)] px-3 py-1.5 text-left transition-shadow hover:shadow-md focus-visible:outline-2 focus-visible:outline-ring";

/**
 * A line of numbers over the board: how many deals sit in every stage and for what amount, then the three workshops
 * and the installation. Every number is a button: a click moves the board to that column, so a manager gets to
 * the place of the funnel in one press.
 */
export const StageSummary = () => {
  const dataProvider = useDataProvider<CrmDataProvider>();
  const translate = useTranslate();
  const { identity } = useGetIdentity();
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
          className={`shrink-0 ${item.count === 0 ? "opacity-60" : ""}`}
        >
          <button
            type="button"
            className={chipClass}
            onClick={() => scrollBoardTo(`[data-board-stage="${item.stage}"]`)}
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
          </button>
        </li>
      ))}
      {WORKSHOPS.map((workshop) => (
        <WorkshopChip
          key={workshop.shop}
          shop={workshop.shop}
          label={translate(workshop.labelKey)}
        />
      ))}
      {canSeeInstallation(identity?.roles) && (
        <li data-direction="installation" className="shrink-0">
          <button
            type="button"
            className={chipClass}
            onClick={() => scrollBoardTo('[data-board-group="installation"]')}
          >
            <span className="truncate text-xs text-[var(--dir-ink)]">
              {translate("crm.board.groups.installation")}
            </span>
            <span className="text-lg font-semibold leading-tight">→</span>
          </button>
        </li>
      )}
    </ul>
  );
};

/** A workshop in the line: the number of its tasks that are not ready yet. */
const WorkshopChip = ({
  shop,
  label,
}: {
  shop: (typeof WORKSHOPS)[number]["shop"];
  label: string;
}) => {
  const { total } = useGetList<ProductionOrder>("production_orders", {
    pagination: { page: 1, perPage: 1 },
    sort: { field: "id", order: "ASC" },
    filter: { shop, stage: "in-progress" },
  });
  return (
    <li data-direction={shop} className="shrink-0">
      <button
        type="button"
        className={chipClass}
        onClick={() => scrollBoardTo(`[data-board-group="${shop}"]`)}
      >
        <span className="truncate text-xs text-[var(--dir-ink)]">{label}</span>
        <span className="text-lg font-semibold leading-tight">
          {total ?? 0}
        </span>
      </button>
    </li>
  );
};
