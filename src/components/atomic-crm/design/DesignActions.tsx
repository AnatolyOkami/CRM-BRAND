import { useQueryClient } from "@tanstack/react-query";
import { Palette } from "lucide-react";
import { useDataProvider, useNotify, useTranslate } from "ra-core";
import { useState } from "react";
import { Button } from "@/components/ui/button";

import { describeCommandError } from "../deals/boardUtils";
import { findDealLabel } from "../deals/dealUtils";
import {
  DealCommandError,
  newRequestKey,
} from "../providers/commons/dealCommands";
import type { CrmDataProvider } from "../providers/types";
import { useConfigurationContext } from "../root/ConfigurationContext";
import type { Deal } from "../types";
import {
  dealNeedsInstall,
  getDesignSteps,
  getMoveTargets,
  isDesignStage,
} from "./designFlow";
import { InstallInfoDialog } from "./InstallInfoDialog";

/**
 * The design in the card of the deal: the next step as a button. The designer takes the task, marks the
 * layout ready and may approve; the manager puts the task and starts the approval. The approval pops up
 * the reminder to agree the installation.
 */
export const DesignActions = ({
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
  const [reminder, setReminder] = useState<Deal | null>(null);
  const steps = getDesignSteps(deal.stage, { canSell, canDesign });
  const inDesign = isDesignStage(deal.stage);
  const targets = getMoveTargets(deal.stage, { canSell, canDesign });
  if (
    deal.archived_at ||
    (!inDesign && steps.length === 0 && targets.length === 0)
  ) {
    return null;
  }

  const go = async (to: string) => {
    setBusy(true);
    try {
      await dataProvider.transitionDeal({
        dealId: deal.id,
        expectedVersion: deal.version,
        toStage: to,
        requestKey: newRequestKey(),
      });
      notify("crm.board.moved", { type: "success" });
      if (to === "approval" && dealNeedsInstall(deal)) {
        setReminder({ ...deal, stage: to });
      }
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

  return (
    <section
      aria-label={translate("crm.design.title")}
      className="flex flex-col gap-2"
    >
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <Palette className="h-4 w-4" />
        {translate("crm.design.title")}
        <span className="font-normal text-muted-foreground">
          · {findDealLabel(dealStages, deal.stage) ?? deal.stage}
        </span>
      </h3>
      {steps.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {steps.map((step) => (
            <Button
              key={`${step.to}-${step.labelKey}`}
              size="sm"
              variant={step.main ? "default" : "outline"}
              disabled={busy}
              onClick={() => void go(step.to)}
            >
              {translate(step.labelKey)}
            </Button>
          ))}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          {translate("crm.design.no_steps")}
        </p>
      )}
      {targets.length > 0 && (
        <label className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">
            {translate("crm.design.move_to")}
          </span>
          <select
            aria-label={translate("crm.design.move_to")}
            value=""
            disabled={busy}
            onChange={(event) => {
              if (event.target.value) void go(event.target.value);
            }}
            className="h-9 min-w-0 rounded-md border bg-background px-2 text-sm"
          >
            <option value="" disabled>
              {translate("crm.design.choose_stage")}
            </option>
            {targets.map((target) => (
              <option key={target} value={target}>
                {findDealLabel(dealStages, target) ?? target}
              </option>
            ))}
          </select>
        </label>
      )}
      <InstallInfoDialog
        deal={reminder}
        reminder
        onClose={() => setReminder(null)}
      />
    </section>
  );
};
