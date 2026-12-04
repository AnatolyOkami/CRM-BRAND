import { useTranslate } from "ra-core";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";

import type { Deal } from "../types";
import {
  AddressEditor,
  ContactEditor,
  DateTimeEditor,
} from "./InstallFieldEditors";
import { installValuesOf } from "./installFormat";
import { useSaveInstallInfo } from "./useSaveInstallInfo";

/**
 * The reminder at the approval: ask the customer where, when and with whom the installation will be.
 * Every field may stay empty: the installer then sees what is missing and clarifies it himself.
 */
export const InstallInfoDialog = ({
  deal,
  reminder,
  onClose,
}: {
  deal: Deal | null;
  /** True when it pops up at the approval, false when somebody edits the data from the card */
  reminder: boolean;
  onClose: () => void;
}) => (
  <Dialog open={deal != null} onOpenChange={(open) => !open && onClose()}>
    <DialogContent className="max-h-[92dvh] overflow-y-auto">
      {deal && (
        <InstallForm
          key={`${deal.id}-${deal.version}`}
          deal={deal}
          reminder={reminder}
          onClose={onClose}
        />
      )}
    </DialogContent>
  </Dialog>
);

const InstallForm = ({
  deal,
  reminder,
  onClose,
}: {
  deal: Deal;
  reminder: boolean;
  onClose: () => void;
}) => {
  const translate = useTranslate();
  const { save, saving } = useSaveInstallInfo(deal);
  const [values, setValues] = useState(installValuesOf(deal));
  const patch = (change: Partial<typeof values>) =>
    setValues((current) => ({ ...current, ...change }));

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {translate(
            reminder ? "crm.install.reminder_title" : "crm.install.title",
          )}
        </DialogTitle>
        <DialogDescription>
          {translate(
            reminder ? "crm.install.reminder_hint" : "crm.install.hint",
          )}
        </DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1.5">
          <Label>{translate("crm.install.address")}</Label>
          <AddressEditor
            autoFocus
            value={values.address}
            onChange={(address) => patch({ address })}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label>{translate("crm.install.when")}</Label>
          <DateTimeEditor
            date={values.date}
            time={values.time}
            onChange={patch}
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label>{translate("crm.install.contact_name")}</Label>
            <ContactEditor
              by="name"
              value={values.contactName}
              onChange={(contactName) => patch({ contactName })}
              onPickContact={({ name, phone }) =>
                patch({
                  contactName: name,
                  ...(phone ? { contactPhone: phone } : {}),
                })
              }
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label>{translate("crm.install.contact_phone")}</Label>
            <ContactEditor
              by="phone"
              value={values.contactPhone}
              onChange={(contactPhone) => patch({ contactPhone })}
              onPickContact={({ name, phone }) =>
                patch({
                  contactPhone: phone,
                  ...(name && !values.contactName ? { contactName: name } : {}),
                })
              }
            />
          </div>
        </div>
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onClose} disabled={saving}>
          {translate(reminder ? "crm.install.later" : "ra.action.cancel")}
        </Button>
        <Button
          disabled={saving}
          onClick={() => void save(values).then((saved) => saved && onClose())}
        >
          {translate("crm.install.save")}
        </Button>
      </DialogFooter>
    </>
  );
};
