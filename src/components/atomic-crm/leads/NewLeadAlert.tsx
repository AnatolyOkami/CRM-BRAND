import { useQueryClient } from "@tanstack/react-query";
import { useGetIdentity, useGetList } from "ra-core";
import { useEffect, useRef } from "react";

import { hasSalesRole } from "../providers/commons/canAccess";
import type { Deal } from "../types";
import { detectNewLead } from "./newLead";
import { armNewLeadSound, playNewLeadSound } from "./newLeadSound";

const POLL_MS = 15_000;

/**
 * Watches the shared queue of new requests for the sales people: when a request arrives, the board is reloaded
 * (its card glows) and one soft sound is played. Nothing is rendered.
 */
export const NewLeadAlert = () => {
  const { identity } = useGetIdentity();
  const queryClient = useQueryClient();
  const enabled = hasSalesRole(identity?.roles);
  const seen = useRef<number | undefined>(undefined);

  const { data } = useGetList<Deal>(
    "deals",
    {
      pagination: { page: 1, perPage: 1 },
      sort: { field: "id", order: "DESC" },
      filter: {
        stage: "opportunity",
        "sales_id@is": null,
        "archived_at@is": null,
      },
    },
    { enabled, refetchInterval: POLL_MS, refetchIntervalInBackground: true },
  );
  const latestId = data == null ? undefined : Number(data[0]?.id) || null;

  useEffect(() => (enabled ? armNewLeadSound() : undefined), [enabled]);

  useEffect(() => {
    if (latestId === undefined) return;
    const next = detectNewLead(seen.current, latestId);
    seen.current = next.seen;
    if (next.isNew) {
      playNewLeadSound();
      void queryClient.invalidateQueries({ queryKey: ["deals"] });
    }
  }, [latestId, queryClient]);

  return null;
};
