import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ChevronDown, Circle, Trash2 } from "lucide-react";
import {
  useDataProvider,
  useGetList,
  useNotify,
  useTranslate,
  type Identifier,
} from "ra-core";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";

import { describeCommandError } from "../deals/boardUtils";
import { DealCommandError } from "../providers/commons/dealCommands";
import type { CrmDataProvider } from "../providers/types";
import type { DealPart } from "../types";
import { summarizeParts } from "./designFlow";

/**
 * Approval by parts: a part of the order (business cards, a sign) can be approved before the rest, and a
 * part with a ready layout of the customer needs no design at all. The marks are visible in the card.
 */
export const DealParts = ({
  dealId,
  canEdit,
}: {
  dealId: Identifier;
  canEdit: boolean;
}) => {
  const translate = useTranslate();
  const notify = useNotify();
  const queryClient = useQueryClient();
  const dataProvider = useDataProvider<CrmDataProvider>();
  const [name, setName] = useState("");
  const [clientLayout, setClientLayout] = useState(false);
  const [busy, setBusy] = useState(false);
  // Closed at first: the manager opens the parts only when the order is approved piece by piece
  const [open, setOpen] = useState(false);
  const { data } = useGetList<DealPart>("deal_parts", {
    filter: { deal_id: dealId },
    pagination: { page: 1, perPage: 100 },
    sort: { field: "id", order: "ASC" },
  });
  const parts = data ?? [];
  const summary = summarizeParts(parts);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
    } catch (error: unknown) {
      const code = error instanceof DealCommandError ? error.code : "unknown";
      notify(describeCommandError(code).messageKey, {
        type: "error",
        messageArgs: { code },
      });
    } finally {
      setBusy(false);
      await Promise.all(
        ["deal_parts", "deal_stage_history"].map((key) =>
          queryClient.invalidateQueries({ queryKey: [key] }),
        ),
      );
    }
  };

  const add = () => {
    if (!name.trim()) return;
    void run(async () => {
      await dataProvider.saveDealPart({
        dealId,
        name: name.trim(),
        clientLayout,
      });
      setName("");
      setClientLayout(false);
    });
  };

  return (
    <section
      aria-label={translate("crm.parts.title")}
      className="flex flex-col gap-2"
    >
      <h3 className="text-sm font-semibold">
        <button
          type="button"
          aria-expanded={open}
          className="flex w-full flex-wrap items-center gap-2 text-left"
          onClick={() => setOpen((value) => !value)}
        >
          <ChevronDown
            className={`h-4 w-4 shrink-0 transition-transform ${open ? "" : "-rotate-90"}`}
          />
          {translate("crm.parts.title")}
          {summary.total > 0 && (
            <Badge variant="outline" className="bg-background/70">
              {translate("crm.parts.summary", {
                approved: summary.approved,
                total: summary.total,
              })}
            </Badge>
          )}
        </button>
      </h3>
      {open && (
        <p className="text-xs text-muted-foreground">
          {translate("crm.parts.hint")}
        </p>
      )}
      {!open ? null : parts.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {translate("crm.parts.none")}
        </p>
      ) : (
        <ul className="flex flex-col gap-1">
          {parts.map((part) => (
            <li
              key={part.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-background/70 px-2 py-1.5 text-sm"
            >
              <span className="flex min-w-0 items-center gap-2">
                {part.approved ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                ) : (
                  <Circle className="h-4 w-4 shrink-0 text-muted-foreground" />
                )}
                <span className="break-words">{part.name}</span>
                {part.client_layout && (
                  <Badge variant="secondary">
                    {translate("crm.parts.client_layout")}
                  </Badge>
                )}
                <span className="text-xs text-muted-foreground">
                  {translate(
                    part.approved
                      ? "crm.parts.approved"
                      : "crm.parts.not_approved",
                  )}
                </span>
              </span>
              {canEdit && (
                <span className="flex shrink-0 gap-1">
                  <Button
                    size="sm"
                    variant={part.approved ? "outline" : "default"}
                    disabled={busy}
                    onClick={() =>
                      void run(() =>
                        dataProvider.saveDealPart({
                          dealId,
                          id: part.id,
                          approved: !part.approved,
                        }),
                      )
                    }
                  >
                    {translate(
                      part.approved
                        ? "crm.parts.take_back"
                        : "crm.parts.approve",
                    )}
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={translate("crm.parts.delete")}
                    disabled={busy}
                    onClick={() =>
                      void run(() => dataProvider.deleteDealPart(part.id))
                    }
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {open && canEdit && (
        <div className="flex flex-wrap items-center gap-2">
          <Input
            aria-label={translate("crm.parts.name")}
            placeholder={translate("crm.parts.name")}
            className="min-w-40 flex-1"
            value={name}
            maxLength={80}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                add();
              }
            }}
          />
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={clientLayout}
              onCheckedChange={(checked) => setClientLayout(checked === true)}
            />
            {translate("crm.parts.client_layout")}
          </label>
          <Button size="sm" variant="outline" disabled={busy} onClick={add}>
            {translate("crm.parts.add")}
          </Button>
        </div>
      )}
    </section>
  );
};
