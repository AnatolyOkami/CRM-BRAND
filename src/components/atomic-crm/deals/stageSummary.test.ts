import { describe, expect, it } from "vitest";

import { buildBlockSummary } from "./stageSummary";

const byId = (rows: Parameters<typeof buildBlockSummary>[0]) =>
  Object.fromEntries(buildBlockSummary(rows).map((block) => [block.id, block]));

describe("buildBlockSummary", () => {
  it("adds up the stages of a block: three sales stages are one number", () => {
    const blocks = byId([
      { stage: "opportunity", count: 2, amount: 1000 },
      { stage: "processing", count: 3, amount: 2000 },
      { stage: "order", count: 1, amount: 500 },
    ]);

    expect(blocks.sales).toMatchObject({ count: 6, amount: 3500 });
    expect(blocks.design).toMatchObject({ count: 0, amount: 0 });
  });

  it("counts the design stages together and the won deals as the completed ones", () => {
    const blocks = byId([
      { stage: "design-task", count: 4, amount: 100 },
      { stage: "approval", count: 1, amount: 50 },
      { stage: "won", count: 7, amount: 9000 },
      { stage: "lost", count: 9, amount: 1 },
    ]);

    expect(blocks.design).toMatchObject({ count: 5, amount: 150 });
    expect(blocks.completion).toMatchObject({ count: 7, amount: 9000 });
  });

  it("lists the blocks of the board in their order", () => {
    const blocks = buildBlockSummary([]);

    expect(blocks.map((block) => block.id)).toEqual([
      "sales",
      "design",
      "typography",
      "wide-format",
      "signs",
      "installation",
      "completion",
    ]);
  });
});
