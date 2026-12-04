import type { StageSummaryRow } from "../types";

/** The stages shown over the board, in the order of the pipeline; the closed ones are not "in work". */
const HIDDEN_STAGES = new Set(["lost"]);

export type StageSummaryItem = StageSummaryRow & { label: string };

/**
 * Joins the numbers of the server with the stages of the configuration: every stage of the pipeline is listed,
 * with zeros when no deal sits in it, so the manager sees the whole funnel at a glance.
 */
export const buildStageSummary = (
  rows: StageSummaryRow[],
  stages: { value: string; label: string }[],
): StageSummaryItem[] =>
  stages
    .filter((stage) => !HIDDEN_STAGES.has(stage.value))
    .map((stage) => {
      const row = rows.find((candidate) => candidate.stage === stage.value);
      return {
        stage: stage.value,
        label: stage.label,
        count: row?.count ?? 0,
        amount: row?.amount ?? 0,
      };
    });
