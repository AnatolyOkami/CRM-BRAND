import type { Deal } from "../types";

/** Stages where the customer still waits for the first reply. */
const FIRST_REPLY_STAGES = ["opportunity", "processing"];

/** Stages of the old pipeline: a deal can leave them, nothing can enter them. */
const RETIRED_STAGES = [
  "sent-to-production",
  "proposal-sent",
  "delayed",
  "to-contact",
  "contacted",
  "in-work",
  "in-negociation",
  "contract-signed",
];

export type ReplyStatus =
  | { kind: "none" }
  | { kind: "replied" }
  | { kind: "pending"; dueAt: Date }
  | { kind: "overdue"; dueAt: Date; lateMs: number };

export const getReplyStatus = (
  deal: Pick<
    Deal,
    "stage" | "first_response_due_at" | "first_responded_at" | "is_historical"
  >,
  now: Date = new Date(),
): ReplyStatus => {
  if (deal.first_responded_at) return { kind: "replied" };
  if (
    !deal.first_response_due_at ||
    deal.is_historical ||
    !FIRST_REPLY_STAGES.includes(deal.stage)
  ) {
    return { kind: "none" };
  }
  const dueAt = new Date(deal.first_response_due_at);
  const lateMs = now.getTime() - dueAt.getTime();
  return lateMs > 0
    ? { kind: "overdue", dueAt, lateMs }
    : { kind: "pending", dueAt };
};

/** What has to happen on the server when a card is dropped on a stage. */
export type MovePlan =
  | { kind: "noop" }
  | { kind: "blocked"; reason: string }
  | { kind: "ask-reason" }
  | { kind: "release" }
  | { kind: "claim" }
  | { kind: "claim-then-move" }
  | { kind: "move" };

export const planMove = (
  deal: Pick<Deal, "stage" | "sales_id"> & {
    sent_to_production_at?: string | null;
  },
  toStage: string,
  options: { sameColumnReorder?: boolean } = {},
): MovePlan => {
  const sameStage = deal.stage === toStage;
  if (sameStage && !options.sameColumnReorder) {
    return { kind: "noop" };
  }
  if (!sameStage) {
    // A finished deal stays finished
    if (deal.stage === "won")
      return { kind: "blocked", reason: "won_is_final" };
    if (RETIRED_STAGES.includes(toStage)) {
      return { kind: "blocked", reason: "invalid_stage" };
    }
    // The order is finished only after the production has finished its part
    if (toStage === "won" && !deal.sent_to_production_at) {
      return { kind: "blocked", reason: "won_requires_ready_order" };
    }
  }
  if (toStage === "lost" && deal.stage !== "lost") {
    return { kind: "ask-reason" };
  }
  const unassigned = deal.sales_id == null;
  if (toStage === "opportunity") {
    if (unassigned)
      return { kind: options.sameColumnReorder ? "move" : "noop" };
    return { kind: "release" };
  }
  if (unassigned) {
    return toStage === "processing"
      ? { kind: "claim" }
      : { kind: "claim-then-move" };
  }
  return { kind: "move" };
};

/**
 * The card that must follow the moved one, found by identity and not by screen index,
 * so that a filtered or paginated board cannot corrupt the order.
 */
export const getNeighborId = <T extends { id: unknown }>(
  column: T[],
  movedId: unknown,
  destinationIndex: number,
): T["id"] | null => {
  const withoutMoved = column.filter((deal) => deal.id !== movedId);
  return withoutMoved[destinationIndex]?.id ?? null;
};

const KNOWN_ERRORS = new Set([
  "refund_exceeds_paid",
  "invalid_amount",
  "invalid_kind",
  "payment_in_future",
  "handoff_required",
  "in_production_locked",
  "won_requires_ready_order",
  "order_stage_required",
  "install_date_required",
  "invalid_date",
  "invalid_stage",
  "result_required",
  "recall_in_past",
  "invalid_source",
  "text_too_long",
  "contact_required",
  "invalid_link",
  "product_name_required",
  "invalid_file",
  "invalid_materials",
  "claim_required",
  "won_requires_handoff",
  "won_is_final",
  "only_head_reopens_lost",
  "reason_required",
  "not_your_deal",
  "forbidden",
  "use_release",
  "release_not_allowed_in_stage",
  "invalid_assignee",
  "deal_closed",
  "nothing_ready_for_install",
  "install_not_planned",
  "not_your_job",
  "already_taken",
  "invalid_status",
  "not_in_production",
  "note_empty",
  "won_requires_full_payment",
  "won_requires_installation",
  "won_requires_handover",
  "install_items_not_ready",
  "install_already_done",
  "invalid_delivery",
  "not_a_pickup",
  "order_not_ready",
  "invalid_items",
  "no_remainder",
  "items_required",
  "office_required",
  "office_not_found",
  "company_not_found",
  "contact_not_found",
  "partner_not_found",
]);

export type CommandErrorView =
  | { conflict: true; messageKey: string }
  | { conflict: false; messageKey: string; code?: string };

export const describeCommandError = (code: string): CommandErrorView => {
  if (code === "deal_already_assigned") {
    return { conflict: true, messageKey: "crm.board.conflict_taken" };
  }
  if (code === "deal_version_conflict" || code === "order_version_conflict") {
    return { conflict: true, messageKey: "crm.board.conflict_version" };
  }
  if (code === "deal_not_found" || code === "order_not_found") {
    return { conflict: true, messageKey: "crm.board.not_found" };
  }
  if (KNOWN_ERRORS.has(code)) {
    return { conflict: false, messageKey: `crm.board.errors.${code}` };
  }
  return { conflict: false, messageKey: "crm.board.error_generic", code };
};
