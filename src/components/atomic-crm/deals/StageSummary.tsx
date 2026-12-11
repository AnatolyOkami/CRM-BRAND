import { useQuery } from "@tanstack/react-query";
import {
  useDataProvider,
  useGetIdentity,
  useGetList,
  useTranslate,
} from "ra-core";

import { useInstallationJobs } from "../installation/useInstallation";
import { canSeeInstallation } from "../providers/commons/canAccess";
import type { CrmDataProvider } from "../providers/types";
import { useConfigurationContext } from "../root/ConfigurationContext";
import type { ProductionOrder } from "../types";
import { BOARD_GROUPS, type BoardGroupId } from "./boardLayout";
import { scrollBoardTo } from "./boardScroll";
import { buildBlockSummary } from "./stageSummary";

const WORKSHOP_GROUPS: Partial<
  Record<BoardGroupId, "typography" | "wide-format" | "signs">
> = {
  typography: "typography",
  "wide-format": "wide-format",
  signs: "signs",
};

const chipClass =
  "flex min-w-28 shrink-0 cursor-pointer flex-col rounded-lg border border-[var(--dir-border)] bg-[var(--dir-bg)] px-3 py-1.5 text-left transition-shadow hover:shadow-md focus-visible:outline-2 focus-visible:outline-ring";

/**
 * A line of numbers over the board, one chip per block of the board: sales, design and approval, the three
 * workshops, the installation and the completed deals. Every chip is a button: a click moves the board to
 * that block.
 */
export const StageSummary = () => {
  const dataProvider = useDataProvider<CrmDataProvider>();
  const translate = useTranslate();
  const { identity } = useGetIdentity();
  const { currency } = useConfigurationContext();
  // The key starts with "deals": every change of a deal on the board refreshes the numbers too
  const { data: rows = [] } = useQuery({
    queryKey: ["deals", "stage_summary"],
    queryFn: () => dataProvider.getStageSummary(),
    refetchInterval: 30000,
    retry: false,
  });
  const showInstall = canSeeInstallation(identity?.roles);
  const { data: installJobs = [] } = useInstallationJobs(showInstall);
  const blocks = buildBlockSummary(rows);

  return (
    <ul
      aria-label="summary"
      className="mb-3 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:thin]"
    >
      {BOARD_GROUPS.map((group) => {
        const label = translate(group.labelKey);
        const shop = WORKSHOP_GROUPS[group.id];
        if (shop) {
          return <WorkshopChip key={group.id} shop={shop} label={label} />;
        }
        if (group.id === "installation") {
          if (!showInstall) return null;
          return (
            <Chip
              key={group.id}
              id={group.id}
              label={label}
              count={
                installJobs.filter((job) => job.install_status !== "done")
                  .length
              }
            />
          );
        }
        const block = blocks.find((candidate) => candidate.id === group.id);
        return (
          <Chip
            key={group.id}
            id={group.id}
            label={label}
            count={block?.count ?? 0}
            amount={
              block && block.amount > 0
                ? block.amount.toLocaleString("ru-RU", {
                    notation: "compact",
                    style: "currency",
                    currency,
                    maximumFractionDigits: 1,
                  })
                : undefined
            }
          />
        );
      })}
    </ul>
  );
};

const Chip = ({
  id,
  label,
  count,
  amount,
}: {
  id: BoardGroupId;
  label: string;
  count: number;
  amount?: string;
}) => (
  <li
    data-direction={id}
    className={`shrink-0 ${count === 0 ? "opacity-60" : ""}`}
  >
    <button
      type="button"
      className={chipClass}
      onClick={() => scrollBoardTo(`[data-board-group="${id}"]`)}
    >
      <span className="truncate text-xs text-[var(--dir-ink)]">{label}</span>
      <span className="flex items-baseline gap-2">
        <span className="text-lg font-semibold leading-tight">{count}</span>
        {amount && (
          <span className="text-xs text-muted-foreground">{amount}</span>
        )}
      </span>
    </button>
  </li>
);

/** A workshop in the line: the number of its tasks that are not ready yet. */
const WorkshopChip = ({
  shop,
  label,
}: {
  shop: "typography" | "wide-format" | "signs";
  label: string;
}) => {
  const { total } = useGetList<ProductionOrder>("production_orders", {
    pagination: { page: 1, perPage: 1 },
    sort: { field: "id", order: "ASC" },
    filter: { shop, stage: "in-progress" },
  });
  return <Chip id={shop} label={label} count={total ?? 0} />;
};
