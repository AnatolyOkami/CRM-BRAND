import { useQueryClient } from "@tanstack/react-query";
import { useDataProvider, useNotify, useTranslate } from "ra-core";
import { useState } from "react";

import { describeCommandError } from "./boardUtils";
import {
  DealCommandError,
  newRequestKey,
} from "../providers/commons/dealCommands";
import type { CrmDataProvider } from "../providers/types";
import { RESPONSIBLE_ROLES, staffName, staffWithRoles } from "../sales/staff";
import { useStaffDirectory } from "../sales/useStaffDirectory";
import type { Deal } from "../types";

/**
 * Who is responsible for the deal: a dropdown with the people of the company who may be (managers,
 * designers, the office head, the owner). A person who cannot choose sees the name only.
 */
export const DealResponsible = ({
  deal,
  fallbackName,
  canEdit,
}: {
  deal: Deal;
  fallbackName: string;
  canEdit: boolean;
}) => {
  const translate = useTranslate();
  const notify = useNotify();
  const queryClient = useQueryClient();
  const dataProvider = useDataProvider<CrmDataProvider>();
  const [busy, setBusy] = useState(false);
  const closed = deal.stage === "won" || deal.stage === "lost";
  const editable = canEdit && !closed && !deal.archived_at;
  const { data: staff = [] } = useStaffDirectory(editable);
  const people = staffWithRoles(staff, RESPONSIBLE_ROLES);

  const label = translate("resources.deals.fields.sales_id");
  if (!editable) {
    return (
      <div className="flex flex-col">
        <span className="text-xs tracking-wide text-muted-foreground">
          {label}
        </span>
        <span className="text-sm">{fallbackName}</span>
      </div>
    );
  }

  const change = async (value: string) => {
    if (!value) return;
    setBusy(true);
    try {
      await dataProvider.setDealResponsible({
        dealId: deal.id,
        expectedVersion: deal.version,
        salesId: Number(value),
        requestKey: newRequestKey(),
      });
      notify("crm.responsible.saved", { type: "success" });
    } catch (error: unknown) {
      const code = error instanceof DealCommandError ? error.code : "unknown";
      const view = describeCommandError(code);
      notify(view.messageKey, {
        type: view.conflict ? "warning" : "error",
        messageArgs: { code },
      });
    } finally {
      setBusy(false);
      await Promise.all(
        ["deals", "deal_stage_history", "tasks"].map((key) =>
          queryClient.invalidateQueries({ queryKey: [key] }),
        ),
      );
    }
  };

  return (
    <label className="flex min-w-0 flex-col">
      <span className="text-xs tracking-wide text-muted-foreground">
        {label}
      </span>
      <select
        aria-label={label}
        value={deal.sales_id == null ? "" : String(deal.sales_id)}
        disabled={busy}
        onChange={(event) => void change(event.target.value)}
        className="h-9 w-full min-w-0 rounded-md border bg-background px-2 text-sm"
      >
        <option value="" disabled>
          {translate("crm.responsible.choose")}
        </option>
        {people.map((person) => (
          <option key={person.id} value={String(person.id)}>
            {staffName(person)}
          </option>
        ))}
        {deal.sales_id != null &&
          !people.some((person) => person.id === deal.sales_id) && (
            <option value={String(deal.sales_id)}>{fallbackName}</option>
          )}
      </select>
    </label>
  );
};
