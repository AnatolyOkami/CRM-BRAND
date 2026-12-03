import { useTranslate, type Identifier } from "ra-core";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

import { getShop } from "../workshops/shops";
import type { InstallJob } from "../types";
import {
  plannedAtFrom,
  readyOrders,
  remainingOrders,
  splitPlanned,
} from "./installJobs";

/** Asks the date, and the time when it is known, of the installation; cancelling changes nothing. */
export const PlanDialog = ({
  job,
  mode,
  busy,
  onSubmit,
  onCancel,
}: {
  job: InstallJob | null;
  mode: "take" | "change";
  busy: boolean;
  onSubmit: (plannedAt: string | null) => void;
  onCancel: () => void;
}) => {
  const translate = useTranslate();
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  useEffect(() => {
    const current = splitPlanned(job?.planned_at ?? null);
    setDate(current.date);
    setTime(current.time);
  }, [job]);
  const plannedAt = plannedAtFrom(date, time);

  return (
    <Dialog open={job != null} onOpenChange={(open) => !open && onCancel()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>
            {translate(
              mode === "take"
                ? "crm.installation.plan_take_title"
                : "crm.installation.plan_change_title",
            )}
          </DialogTitle>
        </DialogHeader>
        {job && <p className="text-sm font-medium">{job.name}</p>}
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (plannedAt) onSubmit(plannedAt);
          }}
        >
          <label className="flex flex-col gap-1 text-sm">
            {translate("crm.installation.date")}
            <Input
              type="date"
              required
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {translate("crm.installation.time")}
            <Input
              type="time"
              value={time}
              onChange={(event) => setTime(event.target.value)}
            />
            <span className="text-xs text-muted-foreground">
              {translate("crm.installation.time_hint")}
            </span>
          </label>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={onCancel}>
              {translate("ra.action.cancel")}
            </Button>
            <Button type="submit" disabled={busy || !plannedAt}>
              {translate(
                mode === "take"
                  ? "crm.installation.take"
                  : "crm.installation.save_date",
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

/**
 * The exception "partial departure": the manager picks the ready items that go with the installer and
 * writes the reason. The rest stays in the job and the installation is not finished.
 */
export const PartialDepartureDialog = ({
  job,
  busy,
  onSubmit,
  onCancel,
}: {
  job: InstallJob | null;
  busy: boolean;
  onSubmit: (orderIds: Identifier[], reason: string) => void;
  onCancel: () => void;
}) => {
  const translate = useTranslate();
  const [chosen, setChosen] = useState<Identifier[]>([]);
  const [reason, setReason] = useState("");
  useEffect(() => {
    setChosen(job ? readyOrders(job).map((order) => order.id) : []);
    setReason("");
  }, [job]);
  const toggle = (id: Identifier) =>
    setChosen((current) =>
      current.includes(id)
        ? current.filter((value) => value !== id)
        : [...current, id],
    );
  const valid = chosen.length > 0 && reason.trim().length > 0;

  return (
    <Dialog open={job != null} onOpenChange={(open) => !open && onCancel()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {translate("crm.installation.partial_title")}
          </DialogTitle>
        </DialogHeader>
        {job && (
          <form
            className="flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (valid) onSubmit(chosen, reason.trim());
            }}
          >
            <p className="text-sm font-medium">{job.name}</p>
            <fieldset className="flex flex-col gap-1">
              <legend className="text-xs text-muted-foreground">
                {translate("crm.installation.partial_items")}
              </legend>
              {readyOrders(job).map((order) => (
                <label
                  key={order.id}
                  className="flex items-start gap-2 text-sm"
                >
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={chosen.includes(order.id)}
                    onChange={() => toggle(order.id)}
                  />
                  <span>
                    {order.product_name} ·{" "}
                    {translate(getShop(order.shop).labelKey)}
                  </span>
                </label>
              ))}
            </fieldset>
            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted-foreground">
                {translate("crm.installation.partial_remainder")}
              </span>
              <ul className="text-sm text-muted-foreground">
                {remainingOrders(job).map((order) => (
                  <li key={order.id}>
                    {order.product_name} ·{" "}
                    {translate(getShop(order.shop).labelKey)}
                  </li>
                ))}
              </ul>
            </div>
            <label className="flex flex-col gap-1 text-sm">
              {translate("crm.installation.partial_reason")}
              <Textarea
                required
                maxLength={1000}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </label>
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" onClick={onCancel}>
                {translate("ra.action.cancel")}
              </Button>
              <Button type="submit" disabled={busy || !valid}>
                {translate("crm.installation.partial_confirm")}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
};
