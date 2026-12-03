import { MapPin } from "lucide-react";
import { useTranslate } from "ra-core";
import { useState } from "react";
import { Button } from "@/components/ui/button";

import type { Deal } from "../types";
import { INSTALL_FIELD_KEYS, missingInstallFields } from "./designFlow";
import { InstallInfoDialog } from "./InstallInfoDialog";

const LABELS = {
  install_address: "crm.install.address",
  install_when: "crm.install.when",
  install_contact_name: "crm.install.contact_name",
  install_contact_phone: "crm.install.contact_phone",
} as const;

/** What is agreed about the installation; the missing data is shown as missing, never hidden. */
export const InstallInfoBlock = ({
  deal,
  canEdit,
}: {
  deal: Deal;
  canEdit: boolean;
}) => {
  const translate = useTranslate();
  const [open, setOpen] = useState(false);
  const missing = missingInstallFields(deal);

  return (
    <section
      aria-label={translate("crm.install.title")}
      className="flex flex-col gap-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <MapPin className="h-4 w-4" />
          {translate("crm.install.title")}
        </h3>
        {canEdit && !deal.archived_at && (
          <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
            {translate("crm.install.edit")}
          </Button>
        )}
      </div>
      <dl className="grid gap-2 sm:grid-cols-2">
        {INSTALL_FIELD_KEYS.map((key) => (
          <div key={key} className="flex flex-col">
            <dt className="text-xs text-muted-foreground">
              {translate(LABELS[key])}
            </dt>
            <dd
              className={
                missing.includes(key)
                  ? "w-fit rounded bg-amber-100 px-1.5 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200"
                  : "text-sm"
              }
            >
              {deal[key]?.trim() || translate("crm.install.missing")}
            </dd>
          </div>
        ))}
      </dl>
      <InstallInfoDialog
        deal={open ? deal : null}
        reminder={false}
        onClose={() => setOpen(false)}
      />
    </section>
  );
};
