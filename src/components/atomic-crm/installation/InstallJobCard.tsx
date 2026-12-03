import { MapPin, MessageSquare, Phone, User } from "lucide-react";
import { useTranslate } from "ra-core";
import { Button } from "@/components/ui/button";

import { getShop } from "../workshops/shops";
import type { InstallJob, InstallStatus } from "../types";
import { canTakeJob, readiness } from "./installJobs";

/**
 * A job of the installation: what is ready of the deal, where and when to come, whom to call, the messages
 * of the workshops. The buttons move the job to the next column: one tap on a phone.
 */
export const InstallJobCard = ({
  job,
  busy,
  canAct,
  onMove,
}: {
  job: InstallJob;
  busy: boolean;
  /** An installer or a manager moves the jobs; the others only look */
  canAct: boolean;
  onMove: (status: InstallStatus) => void;
}) => {
  const translate = useTranslate();
  const { ready, total } = readiness(job);
  const takeable = canTakeJob(job);

  return (
    <div className="flex flex-col gap-2 text-left">
      <p className="break-words text-sm font-semibold">{job.name}</p>
      <ul
        className="flex flex-wrap gap-1"
        aria-label={translate("crm.installation.workshops")}
      >
        {job.orders.map((order) => (
          <li
            key={order.id}
            className={`rounded-full border px-2 py-0.5 text-xs ${
              order.stage === "ready"
                ? "border-emerald-400 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100"
                : "border-rose-300 bg-rose-50 text-rose-900 dark:bg-rose-950/40 dark:text-rose-100"
            }`}
          >
            {translate(getShop(order.shop).labelKey)} ·{" "}
            {translate(`crm.order.stages.${order.stage}`)}
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">
        {translate("crm.installation.ready_of", { ready, total })}
      </p>
      <dl className="flex flex-col gap-1 text-sm">
        <div className="flex items-start gap-1.5">
          <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
          <dd className="min-w-0 break-words">
            {job.install_address || (
              <span className="text-muted-foreground">
                {translate("crm.installation.no_address")}
              </span>
            )}
          </dd>
        </div>
        {job.install_when && (
          <p className="pl-5.5 text-xs text-muted-foreground">
            {translate("crm.installation.when")}: {job.install_when}
          </p>
        )}
        {(job.install_contact_name || job.install_contact_phone) && (
          <div className="flex items-start gap-1.5">
            <User className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
            <dd className="min-w-0 break-words">
              {job.install_contact_name}
              {job.install_contact_phone && (
                <>
                  {" "}
                  <a
                    href={`tel:${job.install_contact_phone.replace(/[^\d+]/g, "")}`}
                    className="inline-flex items-center gap-1 text-primary underline-offset-4 hover:underline"
                  >
                    <Phone className="h-3 w-3" />
                    {job.install_contact_phone}
                  </a>
                </>
              )}
            </dd>
          </div>
        )}
      </dl>
      {job.installer_name && (
        <p className="text-xs text-muted-foreground">
          {translate("crm.installation.installer")}: {job.installer_name}
        </p>
      )}
      {job.notes.length > 0 && (
        <ul className="flex flex-col gap-1">
          {job.notes.map((note) => (
            <li
              key={note.id}
              className="flex items-start gap-1.5 rounded-md bg-amber-50 p-2 text-xs text-amber-950 dark:bg-amber-950/30 dark:text-amber-100"
            >
              <MessageSquare className="mt-0.5 h-3 w-3 shrink-0" />
              <span className="min-w-0 break-words">
                <span className="font-medium">
                  {translate(getShop(note.shop).labelKey)}
                  {note.author ? ` · ${note.author}` : ""}:
                </span>{" "}
                {note.body}
                {note.files.length > 0
                  ? ` (${translate("crm.handoff.files_count", { count: note.files.length })})`
                  : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
      {canAct && (
        <div className="flex flex-wrap gap-2 pt-1">
          {job.install_status === "to-plan" && (
            <Button
              type="button"
              size="sm"
              disabled={busy || !takeable}
              onClick={() => onMove("planned")}
            >
              {translate("crm.installation.take")}
            </Button>
          )}
          {job.install_status === "planned" && (
            <>
              <Button
                type="button"
                size="sm"
                disabled={busy}
                onClick={() => onMove("done")}
              >
                {translate("crm.installation.finish")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => onMove("to-plan")}
              >
                {translate("crm.installation.give_back")}
              </Button>
            </>
          )}
          {job.install_status === "done" && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => onMove("planned")}
            >
              {translate("crm.installation.reopen")}
            </Button>
          )}
          {job.install_status === "to-plan" && !takeable && (
            <p className="text-xs text-muted-foreground">
              {translate("crm.installation.nothing_ready")}
            </p>
          )}
        </div>
      )}
    </div>
  );
};
