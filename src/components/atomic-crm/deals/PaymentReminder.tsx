import { useQueryClient } from "@tanstack/react-query";
import { BellRing } from "lucide-react";
import {
  useDataProvider,
  useGetList,
  useLocaleState,
  useNotify,
  useTranslate,
  type Identifier,
} from "ra-core";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { formatCompanyDateTime, useCompanyTimeZone } from "../misc/companyTime";
import { DealCommandError } from "../providers/commons/dealCommands";
import type { CrmDataProvider } from "../providers/types";
import type { Task } from "../types";
import { describeCommandError } from "./boardUtils";
import { toLocalInputValue } from "./manualDeal";

/**
 * The reminder "get the payment" of a deal: only the manager sees and sets it, the workshops never see
 * anything about money. One reminder per deal; the full payment closes it.
 */
export const PaymentReminder = ({ dealId }: { dealId: Identifier }) => {
  const translate = useTranslate();
  const notify = useNotify();
  const queryClient = useQueryClient();
  const dataProvider = useDataProvider<CrmDataProvider>();
  const [locale = "ru"] = useLocaleState();
  const timeZone = useCompanyTimeZone();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);
  const { data } = useGetList<Task>("tasks", {
    pagination: { page: 1, perPage: 1 },
    sort: { field: "id", order: "ASC" },
    filter: { deal_id: dealId, type: "payment", "done_date@is": null },
  });
  const current = data?.[0];

  const openDialog = () => {
    setValue(
      current?.due_date
        ? toLocalInputValue(new Date(current.due_date))
        : toLocalInputValue(new Date(Date.now() + 86_400_000)),
    );
    setOpen(true);
  };

  const save = async () => {
    if (!value) return;
    setSaving(true);
    try {
      await dataProvider.setPaymentReminder(
        dealId,
        new Date(value).toISOString(),
      );
      notify("crm.payment_reminder.saved", { type: "success" });
      await Promise.all(
        ["tasks", "deal_stage_history"].map((key) =>
          queryClient.invalidateQueries({ queryKey: [key] }),
        ),
      );
      setOpen(false);
    } catch (error: unknown) {
      const code = error instanceof DealCommandError ? error.code : "unknown";
      notify(describeCommandError(code).messageKey, {
        type: "error",
        messageArgs: { code },
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
      <BellRing className="h-4 w-4 text-muted-foreground" />
      <span className="text-muted-foreground">
        {current?.due_date
          ? translate("crm.payment_reminder.set_for", {
              time: formatCompanyDateTime(current.due_date, locale, timeZone),
            })
          : translate("crm.payment_reminder.none")}
      </span>
      <Button size="sm" variant="outline" onClick={openDialog}>
        {translate(
          current ? "crm.payment_reminder.change" : "crm.payment_reminder.set",
        )}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{translate("crm.payment_reminder.title")}</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="payment-reminder-at">
              {translate("crm.payment_reminder.when")}
            </Label>
            <Input
              id="payment-reminder-at"
              type="datetime-local"
              value={value}
              onChange={(event) => setValue(event.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              {translate("crm.payment_reminder.hint")}
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              {translate("ra.action.cancel")}
            </Button>
            <Button disabled={saving || !value} onClick={() => void save()}>
              {translate("crm.payment_reminder.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
