import { useGetIdentity } from "ra-core";

import { cn } from "@/lib/utils";

import { officeBadgeClass } from "./officeColors";
import { useOffices } from "./useOffices";

/** The name of the office a deal or a task belongs to; shown to the people who work for several offices. */
export const OfficeBadge = ({
  officeId,
  className,
}: {
  officeId?: number | string | null;
  className?: string;
}) => {
  const { data: identity } = useGetIdentity();
  const { byId } = useOffices();
  const office = byId(officeId);
  // a person of one office knows whose deals these are
  if (!office || identity?.officeId != null) return null;
  return (
    <span
      className={cn(
        "inline-flex w-fit items-center rounded-full px-2 py-0.5 text-xs font-medium",
        officeBadgeClass(office.code),
        className,
      )}
      title={office.name}
    >
      {office.name}
    </span>
  );
};
