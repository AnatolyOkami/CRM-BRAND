import { describe, expect, it } from "vitest";

import { buildStageSummary } from "./stageSummary";

const stages = [
  { value: "opportunity", label: "Новая" },
  { value: "order", label: "Заказ" },
  { value: "lost", label: "Закрыта" },
];

describe("buildStageSummary", () => {
  it("lists every stage of the pipeline in order, with zeros for an empty one", () => {
    const summary = buildStageSummary(
      [{ stage: "order", count: 3, amount: 120000 }],
      stages,
    );

    expect(
      summary.map((item) => [item.label, item.count, item.amount]),
    ).toEqual([
      ["Новая", 0, 0],
      ["Заказ", 3, 120000],
    ]);
  });

  it("leaves the lost deals out of the numbers over the board", () => {
    const summary = buildStageSummary(
      [{ stage: "lost", count: 9, amount: 1 }],
      stages,
    );

    expect(summary.some((item) => item.stage === "lost")).toBe(false);
  });
});
