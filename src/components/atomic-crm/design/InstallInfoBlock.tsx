import { MapPin } from "lucide-react";
import { useTranslate } from "ra-core";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

import type { Deal } from "../types";
import { missingInstallFields } from "./designFlow";
import {
  AddressEditor,
  ContactEditor,
  DateTimeEditor,
} from "./InstallFieldEditors";
import {
  formatInstallMoment,
  installValuesOf,
  type InstallValues,
} from "./installFormat";
import { useSaveInstallInfo } from "./useSaveInstallInfo";

type FieldKey =
  | "install_address"
  | "install_date"
  | "install_contact_name"
  | "install_contact_phone";

const LABELS: Record<FieldKey, string> = {
  install_address: "crm.install.address",
  install_date: "crm.install.when",
  install_contact_name: "crm.install.contact_name",
  install_contact_phone: "crm.install.contact_phone",
};

/** One field of the block: the value is the button, a click opens its editor right there. */
const InlineField = ({
  label,
  display,
  missing,
  canEdit,
  initial,
  onSave,
  saving,
  children,
}: {
  label: string;
  display: string;
  missing: boolean;
  canEdit: boolean;
  initial: Partial<InstallValues>;
  onSave: (patch: Partial<InstallValues>) => Promise<boolean>;
  saving: boolean;
  children: (
    draft: Partial<InstallValues>,
    setDraft: (patch: Partial<InstallValues>) => void,
  ) => ReactNode;
}) => {
  const translate = useTranslate();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(initial);

  const valueClass = missing
    ? "w-fit rounded bg-amber-100 px-1.5 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200"
    : "text-sm";
  const text = display || translate("crm.install.missing");

  return (
    <div className="flex flex-col">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd>
        {canEdit ? (
          <Popover
            open={open}
            onOpenChange={(next) => {
              if (next) setDraft(initial);
              setOpen(next);
            }}
          >
            <PopoverTrigger
              className={`${valueClass} cursor-pointer text-left underline decoration-dotted underline-offset-4 hover:bg-accent`}
              aria-label={`${label}: ${text}`}
            >
              {text}
            </PopoverTrigger>
            <PopoverContent align="start" className="w-80">
              {children(draft, (patch) =>
                setDraft((current) => ({ ...current, ...patch })),
              )}
              <div className="flex justify-end gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setOpen(false)}
                  disabled={saving}
                >
                  {translate("ra.action.cancel")}
                </Button>
                <Button
                  size="sm"
                  disabled={saving}
                  onClick={() =>
                    void onSave(draft).then((saved) => saved && setOpen(false))
                  }
                >
                  {translate("crm.install.save")}
                </Button>
              </div>
            </PopoverContent>
          </Popover>
        ) : (
          <span className={valueClass}>{text}</span>
        )}
      </dd>
    </div>
  );
};

/**
 * What is agreed about the installation. The missing data is shown as missing, never hidden;
 * a click on a value edits it in place (no "Edit" button).
 */
export const InstallInfoBlock = ({
  deal,
  canEdit,
}: {
  deal: Deal;
  canEdit: boolean;
}) => {
  const translate = useTranslate();
  const { save, saving } = useSaveInstallInfo(deal);
  const values = installValuesOf(deal);
  const missing = missingInstallFields(deal);
  const editable = canEdit && !deal.archived_at;

  const common = { canEdit: editable, onSave: save, saving };
  const label = (key: FieldKey) => translate(LABELS[key]);

  return (
    <section
      aria-label={translate("crm.install.title")}
      className="flex flex-col gap-2"
    >
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <MapPin className="h-4 w-4" />
        {translate("crm.install.title")}
      </h3>
      <dl className="grid gap-2 sm:grid-cols-2">
        <InlineField
          {...common}
          label={label("install_address")}
          display={values.address}
          missing={missing.includes("install_address")}
          initial={{ address: values.address }}
        >
          {(draft, setDraft) => (
            <AddressEditor
              autoFocus
              value={draft.address ?? ""}
              onChange={(address) => setDraft({ address })}
            />
          )}
        </InlineField>
        <InlineField
          {...common}
          label={label("install_date")}
          display={formatInstallMoment(deal)}
          missing={missing.includes("install_date") && !deal.install_when}
          initial={{ date: values.date, time: values.time }}
        >
          {(draft, setDraft) => (
            <DateTimeEditor
              autoFocus
              date={draft.date ?? ""}
              time={draft.time ?? ""}
              onChange={setDraft}
            />
          )}
        </InlineField>
        <InlineField
          {...common}
          label={label("install_contact_name")}
          display={values.contactName}
          missing={missing.includes("install_contact_name")}
          initial={{
            contactName: values.contactName,
            contactPhone: values.contactPhone,
          }}
        >
          {(draft, setDraft) => (
            <ContactEditor
              by="name"
              autoFocus
              value={draft.contactName ?? ""}
              onChange={(contactName) => setDraft({ contactName })}
              onPickContact={({ name, phone }) =>
                setDraft({
                  contactName: name,
                  ...(phone ? { contactPhone: phone } : {}),
                })
              }
            />
          )}
        </InlineField>
        <InlineField
          {...common}
          label={label("install_contact_phone")}
          display={values.contactPhone}
          missing={missing.includes("install_contact_phone")}
          initial={{
            contactName: values.contactName,
            contactPhone: values.contactPhone,
          }}
        >
          {(draft, setDraft) => (
            <ContactEditor
              by="phone"
              autoFocus
              value={draft.contactPhone ?? ""}
              onChange={(contactPhone) => setDraft({ contactPhone })}
              onPickContact={({ name, phone }) =>
                setDraft({
                  contactPhone: phone,
                  ...(name && !draft.contactName ? { contactName: name } : {}),
                })
              }
            />
          )}
        </InlineField>
      </dl>
    </section>
  );
};
