import type { StageSummaryRow } from "../types";
import { BOARD_GROUPS, type BoardGroupId } from "./boardLayout";

/** The old first pipeline: its deals that signed a contract still wait in the sales block. */
const LEGACY_SALES_STAGES = ["contract-signed"];

export interface BlockSummary {
  id: BoardGroupId;
  count: number;
  amount: number;
}

/** The deal stages that make up a block of the board; the workshops and the installation have none. */
export const stagesOfBlock = (id: BoardGroupId): string[] => {
  const group = BOARD_GROUPS.find((candidate) => candidate.id === id);
  const stages = (group?.columns ?? []).flatMap((column) =>
    column.kind === "stage" ? [column.stage] : [],
  );
  return id === "sales" ? [...stages, ...LEGACY_SALES_STAGES] : stages;
};

/**
 * The numbers over the board by block, not by stage: how many deals sit in the sales block, in the design
 * block, and in the completed ones, with their amount. The blocks of the workshops and the installation
 * come from their own cards and are counted elsewhere.
 */
export const buildBlockSummary = (rows: StageSummaryRow[]): BlockSummary[] =>
  BOARD_GROUPS.map((group) => {
    // refused deals are not "completed work": they stay out of the numbers over the board
    const stages = stagesOfBlock(group.id).filter((stage) => stage !== "lost");
    const own = rows.filter((row) => stages.includes(row.stage));
    return {
      id: group.id,
      count: own.reduce((sum, row) => sum + row.count, 0),
      amount: own.reduce((sum, row) => sum + row.amount, 0),
    };
  });
