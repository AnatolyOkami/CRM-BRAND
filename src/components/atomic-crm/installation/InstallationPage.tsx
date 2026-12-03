import { DragDropContext, type OnDragEndResponder } from "@hello-pangea/dnd";
import { useGetIdentity, useTranslate } from "ra-core";

import {
  canSeeInstallation,
  hasSalesRole,
} from "../providers/commons/canAccess";
import type { InstallJob } from "../types";
import { InstallColumn } from "./InstallColumn";
import {
  INSTALL_STATUSES,
  jobsOf,
  parseInstallDroppableId,
} from "./installJobs";
import { useInstallActions } from "./useInstallActions";
import { useInstallationJobs } from "./useInstallation";

const LABELS = {
  "to-plan": "crm.board.columns.install_to_plan",
  planned: "crm.board.columns.install_planned",
  done: "crm.board.columns.done",
} as const;

/**
 * The page of the installer (and of the manager who watches the installation): the jobs by status. On a
 * phone the columns go one under another and the button of a card moves it on; on a computer a card can
 * also be dragged.
 */
export const InstallationPage = () => {
  const translate = useTranslate();
  const { identity } = useGetIdentity();
  const { data: jobs = [], isPending, error } = useInstallationJobs();
  const actions = useInstallActions();
  const canAct = canSeeInstallation(identity?.roles);
  const canManage = hasSalesRole(identity?.roles);

  const onDragEnd: OnDragEndResponder = ({ destination, draggableId }) => {
    const to = destination
      ? parseInstallDroppableId(destination.droppableId)
      : null;
    const dealId = draggableId.replace("install-", "");
    const job = jobs.find((candidate) => String(candidate.deal_id) === dealId);
    if (!to || !job || job.install_status === to) return;
    actions.requestMove(job, to);
  };

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">
        {translate("crm.installation.title")}
      </h1>
      {error && (
        <p className="text-sm text-destructive">
          {translate("crm.installation.load_error")}
        </p>
      )}
      {isPending && !error && (
        <p className="text-sm text-muted-foreground">
          {translate("crm.installation.loading")}
        </p>
      )}
      <DragDropContext onDragEnd={onDragEnd}>
        <div
          data-direction="installation"
          className="grid grid-cols-1 gap-3 rounded-xl border border-[var(--dir-border)] bg-[var(--dir-bg)] p-3 md:grid-cols-3"
        >
          {INSTALL_STATUSES.map((status) => (
            <InstallColumn
              key={status}
              status={status}
              label={translate(LABELS[status])}
              jobs={jobsOf(jobs as InstallJob[], status)}
              canAct={canAct}
              canManage={canManage}
              actions={actions}
              className="min-w-0"
            />
          ))}
        </div>
      </DragDropContext>
      {actions.dialogs}
    </div>
  );
};

InstallationPage.path = "/installation";
