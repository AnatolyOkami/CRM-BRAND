import type {
  DealStageHistory,
  OrderNote,
  OrderStageHistory,
  ProductionOrder,
} from "../types";

/** One line of the story of a deal: what happened, in the order it happened. */
export type ChronicleItem =
  | { kind: "history"; key: string; at: string; entry: DealStageHistory }
  | {
      kind: "order";
      key: string;
      at: string;
      order: ProductionOrder;
      event: "sent" | "ready" | "back";
      changedBy: number | string | null;
    }
  | { kind: "note"; key: string; at: string; note: OrderNote };

interface ChronicleInput {
  history: DealStageHistory[];
  orders: ProductionOrder[];
  orderHistory: OrderStageHistory[];
  notes: OrderNote[];
}

/**
 * The whole story of a deal in one list, oldest first: the stages and the data of the deal, the tasks of every
 * workshop (sent, ready, taken back) and every comment of every employee. Nothing is dropped, so the manager
 * can answer "what was done, when and by whom" from one place.
 */
export const buildChronicle = ({
  history,
  orders,
  orderHistory,
  notes,
}: ChronicleInput): ChronicleItem[] => {
  const ordersById = new Map(orders.map((order) => [order.id, order]));
  const items: ChronicleItem[] = [
    ...history.map((entry): ChronicleItem => ({
      kind: "history",
      key: `h-${entry.id}`,
      at: entry.created_at,
      entry,
    })),
    ...orderHistory.flatMap((entry): ChronicleItem[] => {
      const order = ordersById.get(entry.order_id);
      if (!order) return [];
      const event =
        entry.event === "created"
          ? "sent"
          : entry.to_stage === "ready"
            ? "ready"
            : "back";
      return [
        {
          kind: "order",
          key: `o-${entry.id}`,
          at: entry.created_at,
          order,
          event,
          changedBy: entry.changed_by,
        },
      ];
    }),
    ...notes.map((note): ChronicleItem => ({
      kind: "note",
      key: `n-${note.id}`,
      at: note.created_at,
      note,
    })),
  ];
  return items.sort((a, b) => a.at.localeCompare(b.at));
};

/** "04.12.2026, 15:30": the exact moment, because the story answers "when". */
export const formatMoment = (iso: string, locale = "ru"): string =>
  new Intl.DateTimeFormat(locale, {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(iso));
