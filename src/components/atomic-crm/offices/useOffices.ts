import { useGetList } from "ra-core";

import type { Office } from "../types";

const NO_OFFICES: Office[] = [];

/**
 * The offices of the company. The list is tiny and never changes during a session, so it is fetched once and
 * kept. Without the resource (the demo data) the list is empty and nothing offices-related is shown.
 */
export const useOffices = () => {
  const { data, isPending } = useGetList<Office>(
    "offices",
    {
      pagination: { page: 1, perPage: 20 },
      sort: { field: "position", order: "ASC" },
    },
    { staleTime: 10 * 60 * 1000, retry: false },
  );
  const offices = data ?? NO_OFFICES;
  return {
    offices,
    isPending,
    byId: (id?: number | string | null) =>
      id == null ? undefined : offices.find((office) => office.id === id),
  };
};
