import { useQueryClient } from "@tanstack/react-query";
import { useDataProvider, useNotify, type Identifier } from "ra-core";
import { useState, type ReactNode } from "react";

import { describeCommandError } from "../deals/boardUtils";
import { DealCommandError } from "../providers/commons/dealCommands";
import type { CrmDataProvider } from "../providers/types";
import type { InstallJob, InstallStatus } from "../types";
import { PartialDepartureDialog, PlanDialog } from "./InstallDialogs";
import { INSTALLATION_JOBS_KEY } from "./useInstallation";

type Planning = { job: InstallJob; mode: "take" | "change" };

/**
 * Everything a person does with an installation job: move it, plan or change the date, mark it urgent,
 * confirm a partial departure. Each action is one server command, which decides who may do it. The
 * dialogs (the date to ask when a job is taken, the partial departure) are rendered by `dialogs`.
 */
export const useInstallActions = () => {
  const dataProvider = useDataProvider<CrmDataProvider>();
  const notify = useNotify();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [planning, setPlanning] = useState<Planning | null>(null);
  const [partial, setPartial] = useState<InstallJob | null>(null);

  const run = async (
    action: () => Promise<unknown>,
    successKey = "crm.installation.moved",
  ): Promise<boolean> => {
    setBusy(true);
    try {
      await action();
      notify(successKey, { type: "success" });
      return true;
    } catch (error: unknown) {
      const code = error instanceof DealCommandError ? error.code : "unknown";
      const view = describeCommandError(code);
      notify(view.messageKey, {
        type: view.conflict ? "warning" : "error",
        messageArgs: { code },
      });
      return false;
    } finally {
      setBusy(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: INSTALLATION_JOBS_KEY }),
        queryClient.invalidateQueries({ queryKey: ["deals"] }),
        queryClient.invalidateQueries({ queryKey: ["deal_stage_history"] }),
      ]);
    }
  };

  /** Taking a job asks for the date first: a cancelled form leaves the job where it was. */
  const requestMove = (job: InstallJob, status: InstallStatus) => {
    if (job.install_status === status) return;
    if (status === "planned") {
      setPlanning({ job, mode: "take" });
      return;
    }
    void run(() => dataProvider.setInstallStatus(job.deal_id, status));
  };

  const submitPlan = async (plannedAt: string | null) => {
    if (!planning) return;
    const { job, mode } = planning;
    const done = await run(
      () =>
        mode === "take"
          ? dataProvider.setInstallStatus(job.deal_id, "planned", plannedAt)
          : dataProvider.setInstallDate(job.deal_id, plannedAt),
      mode === "take"
        ? "crm.installation.moved"
        : "crm.installation.date_saved",
    );
    if (done) setPlanning(null);
  };

  const submitPartial = async (orderIds: Identifier[], reason: string) => {
    if (!partial) return;
    const done = await run(
      () =>
        dataProvider.confirmPartialDeparture(partial.deal_id, orderIds, reason),
      "crm.installation.partial_saved",
    );
    if (done) setPartial(null);
  };

  const dialogs: ReactNode = (
    <>
      <PlanDialog
        job={planning?.job ?? null}
        mode={planning?.mode ?? "take"}
        busy={busy}
        onSubmit={(plannedAt) => void submitPlan(plannedAt)}
        onCancel={() => setPlanning(null)}
      />
      <PartialDepartureDialog
        job={partial}
        busy={busy}
        onSubmit={(orderIds, reason) => void submitPartial(orderIds, reason)}
        onCancel={() => setPartial(null)}
      />
    </>
  );

  return {
    busy,
    dialogs,
    requestMove,
    openDate: (job: InstallJob) => setPlanning({ job, mode: "change" }),
    openPartial: (job: InstallJob) => setPartial(job),
    toggleUrgent: (job: InstallJob) =>
      void run(
        () => dataProvider.setInstallUrgent(job.deal_id, !job.urgent),
        job.urgent
          ? "crm.installation.urgent_removed"
          : "crm.installation.urgent_set",
      ),
  };
};

export type InstallActions = ReturnType<typeof useInstallActions>;
