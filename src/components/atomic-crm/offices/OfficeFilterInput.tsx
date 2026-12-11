import { useListFilterContext, useTranslate } from "ra-core";

import { OfficeSelect } from "./OfficeSelect";
import { useNeedsOffice } from "./useNeedsOffice";

/** The board of the owner and the administrator shows every office; this narrows it to one. */
export const OfficeFilterInput = (_: { alwaysOn: boolean; source: string }) => {
  const translate = useTranslate();
  const { filterValues, displayedFilters, setFilters } = useListFilterContext();
  const needsOffice = useNeedsOffice();
  if (!needsOffice) return null;

  const value = (filterValues.office_id as number | undefined) ?? null;
  const onChange = (officeId: number | null) => {
    const next = { ...filterValues };
    if (officeId == null) delete next.office_id;
    else next.office_id = officeId;
    setFilters(next, displayedFilters);
  };
  return (
    <div className="mt-auto flex flex-col">
      <OfficeSelect
        id="office-filter"
        aria-label={translate("crm.offices.label")}
        value={value}
        onChange={onChange}
        emptyLabel={translate("crm.offices.all")}
      />
    </div>
  );
};
