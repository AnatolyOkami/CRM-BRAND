import { useQuery } from "@tanstack/react-query";
import { useDataProvider } from "ra-core";

import type { CrmDataProvider } from "../providers/types";

/** The people of the company with their roles, for the dropdowns of the responsible people. */
export const useStaffDirectory = (enabled = true) => {
  const dataProvider = useDataProvider<CrmDataProvider>();
  return useQuery({
    queryKey: ["staff_directory"],
    queryFn: () => dataProvider.listStaffDirectory(),
    enabled,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
};
