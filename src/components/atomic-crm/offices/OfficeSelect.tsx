import { useTranslate } from "ra-core";

import { useOffices } from "./useOffices";

const selectClass =
  "h-9 rounded-md border border-input bg-background px-2 text-sm";

/** A plain list of the offices. `emptyLabel` adds a first entry that stands for "no office". */
export const OfficeSelect = ({
  id,
  value,
  onChange,
  emptyLabel,
  className,
  "aria-label": ariaLabel,
}: {
  "aria-label"?: string;
  id?: string;
  value: number | string | null;
  onChange: (officeId: number | null) => void;
  emptyLabel?: string;
  className?: string;
}) => {
  const { offices } = useOffices();
  const translate = useTranslate();
  return (
    <select
      id={id}
      aria-label={ariaLabel}
      className={className ?? selectClass}
      value={value == null ? "" : String(value)}
      onChange={(event) =>
        onChange(event.target.value === "" ? null : Number(event.target.value))
      }
    >
      <option value="">{emptyLabel ?? translate("crm.offices.choose")}</option>
      {offices
        .filter((office) => office.is_active)
        .map((office) => (
          <option key={office.id} value={String(office.id)}>
            {office.name}
          </option>
        ))}
    </select>
  );
};
