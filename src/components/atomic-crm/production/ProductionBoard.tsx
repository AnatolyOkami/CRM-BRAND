import { useGetIdentity, useTranslate } from "ra-core";

import { UnifiedBoard } from "../deals/DealListContent";
import { hasProductionRole } from "../providers/commons/canAccess";

/**
 * The page of the workshop employees: the same single board, limited to the columns of the own workshop.
 * The server limits the data in the same way.
 */
export const ProductionBoard = () => {
  const translate = useTranslate();
  const { identity, isPending } = useGetIdentity();

  if (isPending) return null;
  if (!hasProductionRole(identity?.roles)) {
    return (
      <p className="mt-8 text-center text-muted-foreground">
        {translate("ra.message.not_authorized", { _: "Access denied" })}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">
        {translate("crm.production.title")}
      </h1>
      <UnifiedBoard filterValues={{}} />
    </div>
  );
};
