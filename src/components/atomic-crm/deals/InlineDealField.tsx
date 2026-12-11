import { useQueryClient } from "@tanstack/react-query";
import { useNotify, useTranslate, useUpdate } from "ra-core";
import { useEffect, useRef, useState, type ReactNode } from "react";

import type { Deal } from "../types";
import { parseInlineValue, type InlineFieldKind } from "./inlineValue";

interface InlineDealFieldProps {
  deal: Deal;
  field: "name" | "amount" | "expected_closing_date";
  kind: InlineFieldKind;
  /** The small caption above the value; a title has none */
  label?: string;
  canEdit: boolean;
  /** How the stored value is shown when the field is not being edited */
  display: ReactNode;
  className?: string;
}

/** The text that goes into the input for the stored value. */
const toInputValue = (value: unknown): string =>
  value === null || value === undefined ? "" : String(value);

/**
 * A value of the deal that is edited where it is shown: a click turns it into an input, Enter or leaving the field
 * saves, Escape cancels. A person who cannot edit sees the value only.
 */
export const InlineDealField = ({
  deal,
  field,
  kind,
  label,
  canEdit,
  display,
  className,
}: InlineDealFieldProps) => {
  const translate = useTranslate();
  const notify = useNotify();
  const queryClient = useQueryClient();
  const [update] = useUpdate();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing) inputRef.current?.select();
  }, [editing]);

  const open = () => {
    setText(toInputValue(deal[field]));
    setEditing(true);
  };

  const save = () => {
    setEditing(false);
    const value = parseInlineValue(kind, text);
    if (value === undefined) {
      notify("crm.inline.invalid", { type: "warning" });
      return;
    }
    if (value === (deal[field] ?? null)) return;
    update(
      "deals",
      { id: deal.id, data: { [field]: value }, previousData: deal },
      {
        onSuccess: () => {
          notify("crm.inline.saved", { type: "success" });
          void queryClient.invalidateQueries({ queryKey: ["deals"] });
          // the money block of the card shows the amount of the deal too
          void queryClient.invalidateQueries({ queryKey: ["deals_finance"] });
        },
        onError: () => notify("crm.inline.error", { type: "error" }),
      },
    );
  };

  const shown = <span className={className ?? "text-sm"}>{display}</span>;
  const body = !canEdit ? (
    shown
  ) : editing ? (
    <input
      ref={inputRef}
      value={text}
      type={kind === "date" ? "date" : "text"}
      inputMode={kind === "number" ? "decimal" : undefined}
      aria-label={label ?? translate("resources.deals.fields.name")}
      className="h-9 w-full min-w-0 rounded-md border bg-background px-2 text-sm"
      onChange={(event) => setText(event.target.value)}
      onBlur={save}
      onKeyDown={(event) => {
        if (event.key === "Enter") save();
        if (event.key === "Escape") setEditing(false);
      }}
    />
  ) : (
    <button
      type="button"
      title={translate("crm.inline.click_to_edit")}
      className="-mx-1 rounded px-1 text-left hover:bg-muted focus-visible:bg-muted"
      onClick={open}
    >
      {shown}
    </button>
  );

  return (
    <div className="flex min-w-0 flex-col">
      {label && (
        <span className="text-xs tracking-wide text-muted-foreground">
          {label}
        </span>
      )}
      {body}
    </div>
  );
};
