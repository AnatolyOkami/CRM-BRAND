import { describe, expect, it } from "vitest";

import type {
  DealStageHistory,
  OrderNote,
  OrderStageHistory,
  ProductionOrder,
} from "../types";
import { buildChronicle } from "./chronicle";

const order = {
  id: 7,
  shop: "signs",
  product_name: "Вывеска",
} as ProductionOrder;

describe("buildChronicle", () => {
  it("puts the stages, the workshop steps and the notes of every employee in one list, oldest first", () => {
    const history = [
      { id: 1, event: "stage", created_at: "2026-12-01T09:00:00Z" },
      { id: 2, event: "install_status", created_at: "2026-12-05T15:00:00Z" },
    ] as DealStageHistory[];
    const orderHistory = [
      {
        id: 1,
        order_id: 7,
        event: "created",
        created_at: "2026-12-02T10:00:00Z",
      },
      {
        id: 2,
        order_id: 7,
        event: "stage",
        to_stage: "ready",
        created_at: "2026-12-04T12:00:00Z",
      },
    ] as OrderStageHistory[];
    const notes = [
      {
        id: 3,
        order_id: 7,
        body: "Нужен кран",
        created_at: "2026-12-03T08:00:00Z",
      },
    ] as OrderNote[];

    const chronicle = buildChronicle({
      history,
      orders: [order],
      orderHistory,
      notes,
    });

    expect(chronicle.map((item) => item.key)).toEqual([
      "h-1",
      "o-1",
      "n-3",
      "o-2",
      "h-2",
    ]);
    expect(
      chronicle
        .filter((item) => item.kind === "order")
        .map((item) => item.event),
    ).toEqual(["sent", "ready"]);
  });

  it("marks a task taken back to work and skips the steps of an unknown task", () => {
    const orderHistory = [
      {
        id: 1,
        order_id: 7,
        event: "stage",
        to_stage: "in-progress",
        created_at: "2026-12-04T12:00:00Z",
      },
      {
        id: 2,
        order_id: 99,
        event: "created",
        created_at: "2026-12-04T13:00:00Z",
      },
    ] as OrderStageHistory[];

    const chronicle = buildChronicle({
      history: [],
      orders: [order],
      orderHistory,
      notes: [],
    });

    expect(chronicle).toHaveLength(1);
    expect(chronicle[0]).toMatchObject({ kind: "order", event: "back" });
  });
});
