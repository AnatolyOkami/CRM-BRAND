import { Factory, MessageSquare, Plus } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import {
  useDataProvider,
  useGetIdentity,
  useGetList,
  useLocaleState,
  useNotify,
  useTranslate,
  type Identifier,
} from "ra-core";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

import { describeCommandError } from "../deals/boardUtils";
import { hasSalesRole } from "../providers/commons/canAccess";
import { DealCommandError } from "../providers/commons/dealCommands";
import type { CrmDataProvider } from "../providers/types";
import { formatCompanyDateTime, useCompanyTimeZone } from "../misc/companyTime";
import { OrderDialog } from "../production/OrderDialog";
import { OrderMaterials } from "../production/OrderMaterials";
import { useGetSalesName } from "../sales/useGetSalesName";
import type { Deal, ProductionOrder } from "../types";
import { SendToShopDialog, type SendTarget } from "./SendToShopDialog";
import { SHOPS, canSendToWorkshop, type ShopInfo } from "./shops";

/**
 * The three workshops of the deal: Typography, Wide format printing, Signs. Each block shows the state
 * of its tasks and the button that sends a part of the deal there. The parts go separately: to one
 * workshop, to two or to all three, each with its own materials; the deal card does not move.
 */
export const DealWorkshops = ({
  deal,
  canSend,
}: {
  deal: Deal;
  canSend: boolean;
}) => {
  const translate = useTranslate();
  const [target, setTarget] = useState<SendTarget | null>(null);
  const [opened, setOpened] = useState<ProductionOrder | null>(null);
  const { data } = useGetList<ProductionOrder>("production_orders", {
    filter: { deal_id: deal.id },
    pagination: { page: 1, perPage: 100 },
    sort: { field: "id", order: "ASC" },
  });
  const tasks = data ?? [];
  const sendable = canSendToWorkshop(deal.stage) && !deal.archived_at;

  return (
    <section
      aria-label={translate("crm.workshops.title")}
      className="flex flex-col gap-3"
    >
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <Factory className="h-4 w-4" />
        {translate("crm.workshops.title")}
      </h3>
      {canSend && !sendable && (
        <p className="text-xs text-muted-foreground">
          {translate("crm.workshops.not_yet")}
        </p>
      )}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {SHOPS.map((shop) => (
          <ShopBlock
            key={shop.id}
            shop={shop}
            tasks={tasks.filter((task) => task.shop === shop.id)}
            canSend={canSend && sendable}
            onSend={(reorder) => setTarget({ deal, shop: shop.id, reorder })}
            onOpen={setOpened}
          />
        ))}
      </div>
      <SendToShopDialog target={target} onClose={() => setTarget(null)} />
      <OrderDialog order={opened} onClose={() => setOpened(null)} />
    </section>
  );
};

const ShopBlock = ({
  shop,
  tasks,
  canSend,
  onSend,
  onOpen,
}: {
  shop: ShopInfo;
  tasks: ProductionOrder[];
  canSend: boolean;
  onSend: (reorder: boolean) => void;
  onOpen: (task: ProductionOrder) => void;
}) => {
  const translate = useTranslate();
  const [locale = "ru"] = useLocaleState();
  const timeZone = useCompanyTimeZone();
  const [open, setOpen] = useState<Identifier | null>(null);

  return (
    <div
      data-direction={shop.groupId}
      className="flex min-w-0 flex-col gap-2 rounded-lg border border-[var(--dir-border)] bg-[var(--dir-bg)] p-3"
    >
      <h4 className="text-sm font-semibold text-[var(--dir-ink)]">
        {translate(shop.labelKey)}
      </h4>
      {/* The state is always on its own line under the name, at the left, in every block */}
      <Badge variant="outline" className="self-start bg-background/70">
        {tasks.length === 0
          ? translate("crm.workshops.not_sent")
          : translate("crm.workshops.tasks_count", { count: tasks.length })}
      </Badge>

      {tasks.map((task) => (
        <div
          key={task.id}
          className="flex flex-col gap-1 rounded-md bg-background/80 p-2 text-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="min-w-0 break-words font-medium">
              {task.product_name}
              {task.sequence > 1 && (
                <span className="ml-1 text-xs font-normal text-muted-foreground">
                  ({translate("crm.workshops.reorder_n", { n: task.sequence })})
                </span>
              )}
            </span>
            <Badge variant={task.stage === "ready" ? "default" : "secondary"}>
              {translate(`crm.order.stages.${task.stage}`)}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            {task.due_date
              ? translate("crm.workshops.due", { date: task.due_date })
              : translate("crm.order.no_due_date")}
            {task.one_c_number
              ? ` · ${translate("crm.workshops.one_c", { number: task.one_c_number })}`
              : ""}
            {task.stage === "ready" && task.ready_at
              ? ` · ${translate("crm.order.ready_at", {
                  time: formatCompanyDateTime(task.ready_at, locale, timeZone),
                })}`
              : ""}
          </p>
          <p className="text-xs">
            {task.files_count > 0
              ? translate("crm.handoff.files_count", {
                  count: task.files_count,
                })
              : translate("crm.handoff.files_none")}
            {" · "}
            {task.links_count > 0
              ? translate("crm.handoff.links_count", {
                  count: task.links_count,
                })
              : translate("crm.handoff.links_none")}
          </p>
          <TaskPeople task={task} onOpen={() => onOpen(task)} />
          <TaskDelivery task={task} />
          {task.instructions && (
            <p className="whitespace-pre-line text-xs">{task.instructions}</p>
          )}
          <Button
            variant="link"
            size="sm"
            className="h-auto self-start p-0 text-xs"
            onClick={() => setOpen(open === task.id ? null : task.id)}
          >
            {translate(
              open === task.id
                ? "crm.workshops.hide_materials"
                : "crm.workshops.show_materials",
            )}
          </Button>
          {open === task.id && <OrderMaterials orderId={task.id} />}
        </div>
      ))}

      {canSend && (
        <Button
          size="sm"
          variant={tasks.length === 0 ? "default" : "outline"}
          className="h-auto max-w-full self-start whitespace-normal py-1.5 text-left"
          onClick={() => onSend(tasks.length > 0)}
        >
          {tasks.length === 0 ? (
            translate("crm.workshops.send", { shop: translate(shop.labelKey) })
          ) : (
            <>
              <Plus className="mr-1 h-4 w-4" />
              {translate("crm.workshops.add_reorder")}
            </>
          )}
        </Button>
      )}
    </div>
  );
};

/** Who does the task and the notes of the workshop on it; the button opens the task with its notes. */
const TaskPeople = ({
  task,
  onOpen,
}: {
  task: ProductionOrder;
  onOpen: () => void;
}) => {
  const translate = useTranslate();
  const assignee = useGetSalesName(task.assignee_id ?? undefined, {
    enabled: task.assignee_id != null,
  });
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
      <span className="text-muted-foreground">
        {translate("crm.order_notes.assignee")}:{" "}
        {assignee || translate("crm.order_notes.nobody")}
      </span>
      <Button type="button" size="sm" variant="outline" onClick={onOpen}>
        <MessageSquare className="h-3 w-3" />
        {translate("crm.order_notes.open", { count: task.notes_count ?? 0 })}
      </Button>
    </div>
  );
};

/**
 * How the customer gets the task: mounted by the installer or picked up. The manager chooses; for a ready pickup
 * task the manager also marks the real handing over.
 */
const TaskDelivery = ({ task }: { task: ProductionOrder }) => {
  const translate = useTranslate();
  const [locale = "ru"] = useLocaleState();
  const timeZone = useCompanyTimeZone();
  const dataProvider = useDataProvider<CrmDataProvider>();
  const notify = useNotify();
  const queryClient = useQueryClient();
  const { identity } = useGetIdentity();
  const canManage = hasSalesRole(identity?.roles);
  const delivery = task.delivery ?? "install";

  const run = async (action: () => Promise<unknown>, successKey: string) => {
    try {
      await action();
      notify(successKey, { type: "success" });
    } catch (error: unknown) {
      const code = error instanceof DealCommandError ? error.code : "unknown";
      const view = describeCommandError(code);
      notify(view.messageKey, { type: "error", messageArgs: { code } });
    }
    await Promise.all(
      [
        "production_orders",
        "deals",
        "installation_jobs",
        "deal_stage_history",
      ].map((key) => queryClient.invalidateQueries({ queryKey: [key] })),
    );
  };

  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span className="text-muted-foreground">
        {translate("crm.delivery.label")}:
      </span>
      {canManage ? (
        <select
          aria-label={translate("crm.delivery.label")}
          value={delivery}
          onChange={(event) =>
            void run(
              () =>
                dataProvider.setOrderDelivery(
                  task.id,
                  event.target.value === "pickup" ? "pickup" : "install",
                ),
              "crm.delivery.saved",
            )
          }
          className="h-8 rounded-md border bg-background px-2 text-xs"
        >
          <option value="install">{translate("crm.delivery.install")}</option>
          <option value="pickup">{translate("crm.delivery.pickup")}</option>
        </select>
      ) : (
        <span>{translate(`crm.delivery.${delivery}`)}</span>
      )}
      {delivery === "pickup" && task.handed_over_at && (
        <span className="font-medium text-emerald-700 dark:text-emerald-300">
          {translate("crm.delivery.handed_over", {
            time: formatCompanyDateTime(task.handed_over_at, locale, timeZone),
          })}
        </span>
      )}
      {canManage && delivery === "pickup" && task.stage === "ready" && (
        <Button
          type="button"
          size="sm"
          variant={task.handed_over_at ? "outline" : "default"}
          onClick={() =>
            void run(
              () =>
                dataProvider.markOrderHandedOver(task.id, !task.handed_over_at),
              task.handed_over_at
                ? "crm.delivery.handover_removed"
                : "crm.delivery.handover_saved",
            )
          }
        >
          {translate(
            task.handed_over_at
              ? "crm.delivery.take_back"
              : "crm.delivery.hand_over",
          )}
        </Button>
      )}
    </div>
  );
};
