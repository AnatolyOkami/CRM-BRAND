import { useTranslate } from "ra-core";

import { cn } from "@/lib/utils";

import { useOffices } from "../offices/useOffices";

/**
 * The tabs of the owner: the total of the company first, then every office on its own.
 * `value` is an office id, or null for the total.
 */
export const OfficeTabs = ({
  value,
  onChange,
}: {
  value: string | number | null;
  onChange: (officeId: number | null) => void;
}) => {
  const translate = useTranslate();
  const { offices } = useOffices();
  const tabs: { id: number | null; label: string }[] = [
    { id: null, label: translate("crm.offices.total") },
    ...offices
      .filter((office) => office.is_active)
      .map((office) => ({ id: office.id as number, label: office.name })),
  ];
  return (
    <div
      role="tablist"
      aria-label={translate("crm.offices.label")}
      className="flex flex-wrap gap-1 border-b"
    >
      {tabs.map((tab) => {
        const selected = (value ?? null) === tab.id;
        return (
          <button
            key={tab.id ?? "total"}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => onChange(tab.id)}
            className={cn(
              "-mb-px border-b-2 px-4 py-2 text-sm font-medium transition-colors",
              selected
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
};
