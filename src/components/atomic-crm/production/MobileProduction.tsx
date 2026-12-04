import { keepPreviousData } from "@tanstack/react-query";
import { useGetIdentity, useGetList, useTranslate } from "ra-core";
import { useState } from "react";
import { Button } from "@/components/ui/button";

import { hasProductionRole } from "../providers/commons/canAccess";
import type {
  ProductionOrder,
  ProductionShop,
  ProductionStage,
} from "../types";
import { TaskCard } from "../workshops/ShopTaskColumn";
import { SHOPS, canMoveShopTask, taskTone } from "../workshops/shops";
import { OrderDialog } from "./OrderDialog";
import { useOrderCommands } from "./useOrderCommands";

const STAGES: ProductionStage[] = ["in-progress", "ready"];
const PER_PAGE = 50;

/** The tasks of a workshop in one stage: unfinished ones by the due date, ready ones with the latest first. */
const useShopTasks = (
  shop: ProductionShop,
  stage: ProductionStage,
  enabled: boolean,
) =>
  useGetList<ProductionOrder>(
    "production_orders",
    {
      pagination: { page: 1, perPage: PER_PAGE },
      sort:
        stage === "ready"
          ? { field: "ready_at", order: "DESC" }
          : { field: "due_date", order: "ASC" },
      filter: { shop, stage },
    },
    { placeholderData: keepPreviousData, refetchInterval: 15000, enabled },
  );

/**
 * The page of a workshop employee on a phone: the tasks of the own workshop in one column, full width, with two
 * tabs "In work / Ready" and one button on a card instead of dragging. The same data, the same server commands.
 */
export const MobileProduction = () => {
  const translate = useTranslate();
  const { identity, isPending } = useGetIdentity();
  const roles = identity?.roles;
  const shops = SHOPS.filter((shop) => canMoveShopTask(roles, shop.id));
  const [chosenShop, setChosenShop] = useState<ProductionShop | null>(null);
  const [stage, setStage] = useState<ProductionStage>("in-progress");
  const [opened, setOpened] = useState<ProductionOrder | null>(null);
  const commands = useOrderCommands();
  const shop = chosenShop ?? shops[0]?.id ?? "typography";

  const enabled = !isPending && hasProductionRole(roles);
  const inProgress = useShopTasks(shop, "in-progress", enabled);
  const ready = useShopTasks(shop, "ready", enabled);

  if (isPending) return null;
  if (!hasProductionRole(roles)) {
    return (
      <p className="mt-8 text-center text-muted-foreground">
        {translate("ra.message.not_authorized", { _: "Access denied" })}
      </p>
    );
  }

  const current = stage === "ready" ? ready : inProgress;
  const orders = current.data ?? [];
  const counts: Record<ProductionStage, number> = {
    "in-progress": inProgress.total ?? inProgress.data?.length ?? 0,
    ready: ready.total ?? ready.data?.length ?? 0,
  };

  return (
    <div data-direction={shop} className="flex min-w-0 flex-col gap-3">
      <h1 className="text-xl font-semibold">
        {translate("crm.production.title")}
      </h1>
      {shops.length > 1 && (
        <div className="flex gap-2 overflow-x-auto">
          {shops.map((candidate) => (
            <Button
              key={candidate.id}
              size="sm"
              variant={candidate.id === shop ? "default" : "outline"}
              onClick={() => setChosenShop(candidate.id)}
            >
              {translate(candidate.labelKey)}
            </Button>
          ))}
        </div>
      )}
      <div
        role="tablist"
        className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1"
      >
        {STAGES.map((value) => (
          <button
            key={value}
            role="tab"
            type="button"
            aria-selected={stage === value}
            onClick={() => setStage(value)}
            className={`rounded-md px-3 py-2 text-sm font-medium ${
              stage === value
                ? "bg-background shadow-sm"
                : "text-muted-foreground"
            }`}
          >
            {translate(`crm.order.stages.${value}`)}
            <span className="ml-1.5 text-xs font-normal">{counts[value]}</span>
          </button>
        ))}
      </div>
      {orders.length === 0 && (
        <p className="rounded-xl border border-dashed p-4 text-center text-sm text-muted-foreground">
          {translate("crm.production.empty_column")}
        </p>
      )}
      <ul className="flex flex-col gap-3">
        {orders.map((order) => (
          <li
            key={order.id}
            data-direction={order.shop}
            className={`flex flex-col gap-3 rounded-xl border border-l-4 p-3 shadow-sm ${taskTone(order.stage)}`}
          >
            <button
              type="button"
              className="min-w-0 text-left"
              onClick={() => setOpened(order)}
            >
              <TaskCard order={order} />
            </button>
            <Button
              type="button"
              disabled={commands.busy}
              variant={order.stage === "ready" ? "outline" : "default"}
              className="h-11 w-full text-base"
              onClick={() =>
                void commands.moveOrder(
                  order,
                  order.stage === "ready" ? "in-progress" : "ready",
                )
              }
            >
              {translate(
                order.stage === "ready"
                  ? "crm.production.back_to_work"
                  : "crm.production.mark_ready",
              )}
            </Button>
          </li>
        ))}
      </ul>
      <OrderDialog order={opened} onClose={() => setOpened(null)} />
    </div>
  );
};
