import { useQuery } from "@tanstack/react-query";
import { useDataProvider } from "ra-core";

import type { CrmDataProvider } from "../providers/types";

export const INSTALLATION_JOBS_KEY = ["installation_jobs"];

/** The jobs of the installation board; they are read again every little while, a phone stays open all day. */
export const useInstallationJobs = (enabled = true) => {
  const dataProvider = useDataProvider<CrmDataProvider>();
  return useQuery({
    queryKey: INSTALLATION_JOBS_KEY,
    queryFn: () => dataProvider.listInstallationJobs(),
    refetchInterval: 20000,
    enabled,
    retry: false,
  });
};
