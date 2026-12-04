import { useQueryClient } from "@tanstack/react-query";
import { useDataProvider, useNotify } from "ra-core";
import { useCallback, useState } from "react";

import { describeCommandError } from "../deals/boardUtils";
import { DealCommandError } from "../providers/commons/dealCommands";
import type { CrmDataProvider } from "../providers/types";
import type { Deal } from "../types";
import { installValuesOf, type InstallValues } from "./installFormat";

/** Saves the installation data of a deal: the fields not in the patch keep their value. Resolves true when saved. */
export const useSaveInstallInfo = (deal: Deal) => {
  const notify = useNotify();
  const queryClient = useQueryClient();
  const dataProvider = useDataProvider<CrmDataProvider>();
  const [saving, setSaving] = useState(false);

  const save = useCallback(
    async (patch: Partial<InstallValues>): Promise<boolean> => {
      const values = { ...installValuesOf(deal), ...patch };
      setSaving(true);
      try {
        await dataProvider.setInstallInfo({
          dealId: deal.id,
          address: values.address,
          // the free text of an old deal stays as it was
          when: deal.install_when ?? undefined,
          contactName: values.contactName,
          contactPhone: values.contactPhone,
          date: values.date || null,
          time: values.time || null,
        });
        notify("crm.install.saved", { type: "success" });
        await Promise.all(
          ["deals", "deal_stage_history"].map((key) =>
            queryClient.invalidateQueries({ queryKey: [key] }),
          ),
        );
        return true;
      } catch (error: unknown) {
        const code = error instanceof DealCommandError ? error.code : "unknown";
        notify(describeCommandError(code).messageKey, {
          type: "error",
          messageArgs: { code },
        });
        return false;
      } finally {
        setSaving(false);
      }
    },
    [deal, dataProvider, notify, queryClient],
  );

  return { save, saving };
};
