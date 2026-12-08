/**
 * Decides whether the newest waiting request is one the person has not been told about yet.
 * `seen` is undefined before the first answer: what is already waiting when the page opens makes no sound.
 */
export const detectNewLead = (
  seen: number | undefined,
  latestId: number | null,
): { seen: number; isNew: boolean } => {
  if (seen === undefined) return { seen: latestId ?? 0, isNew: false };
  if (latestId != null && latestId > seen)
    return { seen: latestId, isNew: true };
  return { seen, isNew: false };
};

/** A request that has just come in and that nobody has taken yet: its card glows. */
export const isNewLead = (deal: { stage: string; sales_id?: unknown }) =>
  deal.stage === "opportunity" && deal.sales_id == null;
