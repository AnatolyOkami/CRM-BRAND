import { useQueryClient } from "@tanstack/react-query";
import { useDataProvider, useNotify, useTranslate } from "ra-core";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { describeCommandError } from "../deals/boardUtils";
import { DealCommandError } from "../providers/commons/dealCommands";
import type { CrmDataProvider } from "../providers/types";
import type { Deal } from "../types";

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
  const notify = useNotify();
  const queryClient = useQueryClient();
  const dataProvider = useDataProvider<CrmDataProvider>();
  const [address, setAddress] = useState(deal.install_address ?? "");
  const [when, setWhen] = useState(deal.install_when ?? "");
  const [contactName, setContactName] = useState(
    deal.install_contact_name ?? "",
  );
  const [contactPhone, setContactPhone] = useState(
    deal.install_contact_phone ?? "",
  );
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      await dataProvider.setInstallInfo({
        dealId: deal.id,
        address,
        when,
        contactName,
        contactPhone,
      });
      notify("crm.install.saved", { type: "success" });
      await Promise.all(
        ["deals", "deal_stage_history"].map((key) =>
          queryClient.invalidateQueries({ queryKey: [key] }),
        ),
      );
      onClose();
    } catch (error: unknown) {
      const code = error instanceof DealCommandError ? error.code : "unknown";
      notify(describeCommandError(code).messageKey, {
        type: "error",
        messageArgs: { code },
      });
      setSaving(false);
    }
  };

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
          <Label htmlFor="install-address">
            {translate("crm.install.address")}
          </Label>
          <Input
            id="install-address"
            value={address}
            maxLength={300}
            autoFocus
            onChange={(event) => setAddress(event.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="install-when">{translate("crm.install.when")}</Label>
          <Input
            id="install-when"
            value={when}
            maxLength={200}
            placeholder={translate("crm.install.when_placeholder")}
            onChange={(event) => setWhen(event.target.value)}
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="install-contact">
              {translate("crm.install.contact_name")}
            </Label>
            <Input
              id="install-contact"
              value={contactName}
              maxLength={120}
              onChange={(event) => setContactName(event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="install-phone">
              {translate("crm.install.contact_phone")}
            </Label>
            <Input
              id="install-phone"
              type="tel"
              value={contactPhone}
              maxLength={60}
              onChange={(event) => setContactPhone(event.target.value)}
            />
          </div>
        </div>
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onClose} disabled={saving}>
          {translate(reminder ? "crm.install.later" : "ra.action.cancel")}
        </Button>
        <Button onClick={() => void save()} disabled={saving}>
          {translate("crm.install.save")}
        </Button>
      </DialogFooter>
    </>
  );
};
