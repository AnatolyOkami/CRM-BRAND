import { Draggable, Droppable } from "@hello-pangea/dnd";
import { OfficeBadge } from "../offices/OfficeBadge";
import { keepPreviousData } from "@tanstack/react-query";
import { MessageSquare, Paperclip } from "lucide-react";
import { useGetList, useTranslate } from "ra-core";
import { useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

import { isOrderLate } from "../production/orderBoardUtils";
import type {
  ProductionOrder,
  ProductionShop,
  ProductionStage,
} from "../types";
import { useGetSalesName } from "../sales/useGetSalesName";
import { shopDroppableId, taskTone } from "./shops";

const PAGE_SIZE = 25;

/**
 * One column of a workshop on the single board. The cards are the tasks of the workshop, copies of the
 * deal cards for this workshop, with the number of the order and the progress that the role may see.
 */
export const ShopTaskColumn = ({
  shop,
  stage,
  label,
  canMove,
  onData,
  onOpen,
}: {
  shop: ProductionShop;
  stage: ProductionStage;
  label: string;
  canMove: boolean;
  onData: (droppableId: string, orders: ProductionOrder[]) => void;
  onOpen: (order: ProductionOrder) => void;
}) => {
  const translate = useTranslate();
  const [limit, setLimit] = useState(PAGE_SIZE);
  const droppableId = shopDroppableId(shop, stage);
  // Unfinished tasks by due date, the ready ones with the latest first
  const sort =
    stage === "ready"
      ? ({ field: "ready_at", order: "DESC" } as const)
      : ({ field: "due_date", order: "ASC" } as const);
  const { data, total } = useGetList<ProductionOrder>(
    "production_orders",
    {
      pagination: { page: 1, perPage: limit },
      sort,
      filter: { shop, stage },
    },
    { placeholderData: keepPreviousData, refetchInterval: 15000 },
  );
  const orders = useMemo(() => data ?? [], [data]);
  useEffect(() => {
    onData(droppableId, orders);
  }, [droppableId, onData, orders]);
  const allLoaded = total != null && orders.length >= total;

  return (
    <div className="flex w-72 shrink-0 flex-col pb-8">
      <div className="flex flex-col items-center">
        <h3 className="text-base font-medium">
          {label}
          <span className="ml-2 text-sm font-normal text-muted-foreground">
            {total ?? orders.length}
          </span>
        </h3>
        <p className="text-sm text-muted-foreground"> </p>
      </div>
      <Droppable droppableId={droppableId}>
        {(provided, snapshot) => (
          <div
            ref={provided.innerRef}
            {...provided.droppableProps}
            className={`mt-2 flex min-h-24 flex-col gap-2 rounded-2xl ${
              snapshot.isDraggingOver ? "bg-background/60" : ""
            }`}
          >
            {orders.map((order, index) => (
              <Draggable
                key={order.id}
                draggableId={`order-${order.id}`}
                index={index}
                isDragDisabled={!canMove}
              >
                {(dragProvided, dragSnapshot) => (
                  <div
                    ref={dragProvided.innerRef}
                    {...dragProvided.draggableProps}
                    {...dragProvided.dragHandleProps}
                    onClick={() => onOpen(order)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") onOpen(order);
                    }}
                    data-direction={shop}
                    className={`cursor-pointer rounded-xl border border-l-4 p-3 text-left shadow-sm transition-shadow ${taskTone(order.stage)} ${
                      dragSnapshot.isDragging ? "shadow-lg" : ""
                    }`}
                  >
                    <TaskCard order={order} />
                  </div>
                )}
              </Draggable>
            ))}
            {provided.placeholder}
          </div>
        )}
      </Droppable>
      {!allLoaded && orders.length > 0 && (
        <Button
          variant="ghost"
          size="sm"
          className="mt-2"
          onClick={() => setLimit((current) => current + PAGE_SIZE)}
        >
          {translate("crm.board.show_more")} ({orders.length}/{total})
        </Button>
      )}
    </div>
  );
};

export const TaskCard = ({ order }: { order: ProductionOrder }) => {
  const translate = useTranslate();
  const late = isOrderLate(order);
  const assignee = useGetSalesName(order.assignee_id ?? undefined, {
    enabled: order.assignee_id != null,
  });
  return (
    <div className="flex flex-col gap-1">
      <OfficeBadge officeId={order.office_id} />
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm font-semibold">
          {translate("crm.order.number", { number: order.deal_id })}
        </p>
        {order.sequence > 1 && (
          <Badge variant="secondary">
            {translate("crm.workshops.reorder_n", { n: order.sequence })}
          </Badge>
        )}
      </div>
      {order.customer_name && (
        <p className="truncate text-sm">{order.customer_name}</p>
      )}
      <p className="line-clamp-2 text-sm">{order.product_name}</p>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        {order.due_date ? (
          <span className={late ? "font-medium text-destructive" : undefined}>
            {translate("crm.workshops.due", { date: order.due_date })}
          </span>
        ) : (
          <span>{translate("crm.order.no_due_date")}</span>
        )}
        <span className="inline-flex items-center gap-0.5">
          <Paperclip className="h-3 w-3" />
          {order.files_count}
        </span>
        {!!order.notes_count && (
          <span className="inline-flex items-center gap-0.5">
            <MessageSquare className="h-3 w-3" />
            {order.notes_count}
          </span>
        )}
        {order.one_c_number && (
          <span>
            {translate("crm.workshops.one_c", { number: order.one_c_number })}
          </span>
        )}
      </div>
      {assignee && (
        <p className="truncate text-xs text-muted-foreground">
          {translate("crm.order_notes.assignee")}: {assignee}
        </p>
      )}
    </div>
  );
};
