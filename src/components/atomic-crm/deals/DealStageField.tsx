import { useQueryClient } from "@tanstack/react-query";
import { useDataProvider, useNotify, useTranslate } from "ra-core";
import { useState } from "react";

import { getMoveTargets } from "../design/designFlow";
import {
  DealCommandError,
  newRequestKey,
} from "../providers/commons/dealCommands";
import type { CrmDataProvider } from "../providers/types";
import { useConfigurationContext } from "../root/ConfigurationContext";
import type { Deal } from "../types";
import { describeCommandError } from "./boardUtils";
import { findDealLabel } from "./dealUtils";

/**
 * The stage of the deal in the card: a click on its name opens the list of the stages the person may move the deal to.
 * Where no move is possible from the stage, the name is plain text.
 */
export const DealStageField = ({
  deal,
  canSell,
  canDesign,
}: {
  deal: Deal;
  canSell: boolean;
  canDesign: boolean;
}) => {
  const translate = useTranslate();
  const notify = useNotify();
  const queryClient = useQueryClient();
  const dataProvider = useDataProvider<CrmDataProvider>();
  const { dealStages } = useConfigurationContext();
  const [busy, setBusy] = useState(false);
  const label = findDealLabel(dealStages, deal.stage) ?? deal.stage;
  const targets = deal.archived_at
    ? []
    : getMoveTargets(deal.stage, { canSell, canDesign });

  const move = async (to: string) => {
    if (!to) return;
    setBusy(true);
    try {
      await dataProvider.transitionDeal({
        dealId: deal.id,
        expectedVersion: deal.version,
        toStage: to,
        requestKey: newRequestKey(),
      });
      notify("crm.board.moved", { type: "success" });
    } catch (error: unknown) {
      const code = error instanceof DealCommandError ? error.code : "unknown";
      const view = describeCommandError(code);
      notify(view.messageKey, {
        type: view.conflict ? "warning" : "error",
        messageArgs: { code },
      });
    } finally {
      setBusy(false);
      await Promise.all(
        ["deals", "deal_stage_history", "tasks"].map((key) =>
          queryClient.invalidateQueries({ queryKey: [key] }),
        ),
      );
    }
  };

  const caption = translate("resources.deals.fields.stage");
  if (targets.length === 0) {
    return (
      <div className="flex min-w-0 flex-col">
        <span className="text-xs tracking-wide text-muted-foreground">
          {caption}
        </span>
        <span className="text-sm">{label}</span>
      </div>
    );
  }
  return (
    <label className="flex min-w-0 flex-col">
      <span className="text-xs tracking-wide text-muted-foreground">
        {caption}
      </span>
      <select
        aria-label={caption}
        value={deal.stage}
        disabled={busy}
        onChange={(event) => void move(event.target.value)}
        className="h-9 w-full min-w-0 rounded-md border bg-background px-2 text-sm"
      >
        <option value={deal.stage}>{label}</option>
        {targets.map((target) => (
          <option key={target} value={target}>
            {findDealLabel(dealStages, target) ?? target}
          </option>
        ))}
      </select>
    </label>
  );
};
