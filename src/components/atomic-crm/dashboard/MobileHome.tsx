import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import {
  useDataProvider,
  useGetIdentity,
  useGetList,
  useTranslate,
} from "ra-core";
import { Link } from "react-router";

import { BOARD_GROUPS } from "../deals/boardLayout";
import { buildBlockSummary } from "../deals/stageSummary";
import { MobileContent } from "../layout/MobileContent";
import MobileHeader from "../layout/MobileHeader";
import { useBranding } from "../offices/useBranding";
import type { CrmDataProvider } from "../providers/types";
import { useConfigurationContext } from "../root/ConfigurationContext";
import { isDone, isDueToday, isOverdue } from "../tasks/tasksPredicate";
import type { Task } from "../types";

// The blocks that deal cards pass through before the workshops: the manager sees them on the home screen
const HOME_BLOCKS = ["sales", "design", "completion"] as const;

const Tile = ({
  to,
  label,
  value,
  hint,
  tone,
}: {
  to: string;
  label: string;
  value: number;
  hint?: string;
  tone?: "alert";
}) => (
  <Link
    to={to}
    className="flex min-h-24 flex-col justify-between rounded-2xl border bg-card p-4 shadow-sm active:scale-[0.98] active:bg-accent"
  >
    <span className="text-sm text-muted-foreground">{label}</span>
    <span className="flex items-baseline gap-2">
      <span
        className={`text-3xl font-semibold leading-none ${
          tone === "alert" && value > 0 ? "text-destructive" : ""
        }`}
      >
        {value}
      </span>
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </span>
  </Link>
);

/** The first screen of a manager on a phone: what needs attention today, then the numbers of the pipeline. */
export const MobileHome = () => {
  const translate = useTranslate();
  const { identity } = useGetIdentity();
  const { currency } = useConfigurationContext();
  const { darkModeLogo, lightModeLogo, title } = useBranding();
  const dataProvider = useDataProvider<CrmDataProvider>();

  const { data: rows = [] } = useQuery({
    queryKey: ["deals", "stage_summary"],
    queryFn: () => dataProvider.getStageSummary(),
    refetchInterval: 30000,
    retry: false,
  });
  const { data: tasks = [] } = useGetList<Task>(
    "tasks",
    {
      pagination: { page: 1, perPage: 1000 },
      sort: { field: "due_date", order: "ASC" },
      filter: { sales_id: identity?.id },
    },
    { enabled: !!identity },
  );

  const open = tasks.filter((task) => !isDone(task));
  const overdue = open.filter((task) => isOverdue(task.due_date)).length;
  const today = open.filter((task) => isDueToday(task.due_date)).length;
  const blocks = buildBlockSummary(rows);
  const firstName = identity?.fullName?.split(" ")[0];

  return (
    <>
      <MobileHeader>
        <img className="[.light_&]:hidden h-7" src={darkModeLogo} alt={title} />
        <img className="[.dark_&]:hidden h-7" src={lightModeLogo} alt={title} />
      </MobileHeader>
      <MobileContent>
        <h1 className="mt-2 mb-4 text-2xl font-semibold">
          {firstName
            ? translate("crm.home.greeting", { name: firstName })
            : translate("crm.home.greeting_anonymous")}
        </h1>

        <h2 className="mb-2 text-sm font-medium text-muted-foreground">
          {translate("crm.home.tasks")}
        </h2>
        <div className="mb-6 grid grid-cols-2 gap-3">
          <Tile
            to="/tasks"
            label={translate("crm.home.overdue")}
            value={overdue}
            tone="alert"
          />
          <Tile to="/tasks" label={translate("crm.home.today")} value={today} />
        </div>

        <h2 className="mb-2 text-sm font-medium text-muted-foreground">
          {translate("crm.home.pipeline")}
        </h2>
        <div className="grid grid-cols-2 gap-3">
          {HOME_BLOCKS.map((id) => {
            const group = BOARD_GROUPS.find((candidate) => candidate.id === id);
            const block = blocks.find((candidate) => candidate.id === id);
            if (!group) return null;
            return (
              <Tile
                key={id}
                to="/deals"
                label={translate(group.labelKey)}
                value={block?.count ?? 0}
                hint={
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
        </div>

        <Link
          to="/deals"
          className="mt-6 flex items-center justify-between rounded-2xl bg-primary px-4 py-4 text-primary-foreground active:opacity-90"
        >
          <span className="font-medium">
            {translate("crm.home.open_board")}
          </span>
          <ChevronRight className="size-5" />
        </Link>
      </MobileContent>
    </>
  );
};
