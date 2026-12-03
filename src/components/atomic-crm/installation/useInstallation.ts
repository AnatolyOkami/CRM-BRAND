import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useDataProvider, useNotify, type Identifier } from "ra-core";
import { useState } from "react";

import { describeCommandError } from "../deals/boardUtils";
import { DealCommandError } from "../providers/commons/dealCommands";
import type { CrmDataProvider } from "../providers/types";
import type { InstallStatus } from "../types";

const KEY = ["installation_jobs"];

/** The jobs of the installation board; they are read again every little while, a phone stays open all day. */
export const useInstallationJobs = (enabled = true) => {
  const dataProvider = useDataProvider<CrmDataProvider>();
  return useQuery({
    queryKey: KEY,
    queryFn: () => dataProvider.listInstallationJobs(),
    refetchInterval: 20000,
    enabled,
    retry: false,
  });
};

/** Moving a job between the columns: one server command, which decides who may do it. */
export const useInstallCommands = () => {
  const dataProvider = useDataProvider<CrmDataProvider>();
  const notify = useNotify();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);

  const setStatus = async (dealId: Identifier, status: InstallStatus) => {
    setBusy(true);
    try {
      await dataProvider.setInstallStatus(dealId, status);
      notify("crm.installation.moved", { type: "success" });
    } catch (error: unknown) {
      const code = error instanceof DealCommandError ? error.code : "unknown";
      const view = describeCommandError(code);
      notify(view.messageKey, {
        type: view.conflict ? "warning" : "error",
        messageArgs: { code },
      });
    } finally {
      setBusy(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: KEY }),
        queryClient.invalidateQueries({ queryKey: ["deals"] }),
      ]);
    }
  };

  return { setStatus, busy };
};
