import { useTranslate } from "ra-core";
import { useController } from "react-hook-form";

import { Label } from "@/components/ui/label";

import { OfficeSelect } from "../offices/OfficeSelect";

/** The office of a person: empty for somebody who works for every office (owner, administrator, workshops, installers). */
export const StaffOfficeInput = ({
  source = "office_id",
}: {
  source?: string;
}) => {
  const translate = useTranslate();
  const { field } = useController({ name: source, defaultValue: null });
  return (
    <div className="flex flex-col gap-2 rounded-md border p-3">
      <Label htmlFor="staff-office">{translate("crm.offices.label")}</Label>
      <OfficeSelect
        id="staff-office"
        value={field.value ?? null}
        onChange={field.onChange}
        emptyLabel={translate("crm.offices.none")}
        className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
      />
      <p className="text-xs text-muted-foreground">
        {translate("crm.offices.help")}
      </p>
    </div>
  );
};
