import { ChevronDown, ChevronRight } from "lucide-react";
import { useGetList, useLocaleState, useTranslate } from "ra-core";
import { useState } from "react";

import { formatRelativeDate } from "../misc/RelativeDate";
import { useConfigurationContext } from "../root/ConfigurationContext";
import { useGetSalesName } from "../sales/useGetSalesName";
import type { DealStageHistory } from "../types";
import { findDealLabel } from "./dealUtils";

/**
 * Who changed the owner or the stage of the deal, when and why. The list is folded: it is not what a
 * person comes to the card for, so it opens on demand and loads only then.
 */
export const DealHistory = ({
  dealId,
}: {
  dealId: DealStageHistory["deal_id"];
}) => {
  const translate = useTranslate();
  const [open, setOpen] = useState(false);
  const { data, isPending } = useGetList<DealStageHistory>(
    "deal_stage_history",
    {
      filter: { deal_id: dealId },
      sort: { field: "id", order: "DESC" },
      pagination: { page: 1, perPage: 100 },
    },
    { enabled: open },
  );
  const Chevron = open ? ChevronDown : ChevronRight;

  return (
    <section aria-label={translate("crm.deal_history.title")}>
      <button
        type="button"
        aria-expanded={open}
        className="flex items-center gap-1 text-sm font-semibold text-muted-foreground hover:text-foreground"
        onClick={() => setOpen((current) => !current)}
      >
        <Chevron className="h-4 w-4" />
        {translate("crm.deal_history.title")}
        {open && data?.length ? (
          <span className="font-normal">({data.length})</span>
        ) : null}
      </button>
      {open && (
        <div className="mt-2">
          {isPending ? null : !data?.length ? (
            <p className="text-sm text-muted-foreground">
              {translate("crm.deal_history.empty")}
            </p>
          ) : (
            <ol className="flex flex-col gap-2">
              {data.map((entry) => (
                <HistoryEntry key={entry.id} entry={entry} />
              ))}
            </ol>
          )}
        </div>
      )}
    </section>
  );
};

export const HistoryEntry = ({ entry }: { entry: DealStageHistory }) => {
  const translate = useTranslate();
  const [locale = "ru"] = useLocaleState();
  const { dealStages } = useConfigurationContext();
  const author = useGetSalesName(entry.changed_by ?? undefined, {
    enabled: entry.changed_by != null,
  });
  const newOwner = useGetSalesName(entry.to_sales_id ?? undefined, {
    enabled: entry.to_sales_id != null,
  });
  const stageLabel = (code: string | null) =>
    (code && findDealLabel(dealStages, code)) || code || "";

  let text: string;
  switch (entry.event) {
    case "created":
      text = translate("crm.deal_history.created");
      break;
    case "claimed":
      text = translate("crm.deal_history.claimed", { who: newOwner });
      break;
    case "assigned":
      text = translate("crm.deal_history.assigned", { who: newOwner });
      break;
    case "released":
      text = translate("crm.deal_history.released");
      break;
    case "call":
      text = translate("crm.deal_history.call");
      break;
    case "source":
      text = translate("crm.deal_history.source");
      break;
    case "handoff":
      text = translate("crm.deal_history.handoff");
      break;
    case "payment_due":
      text = translate("crm.deal_history.payment_due");
      break;
    case "material":
      text = translate("crm.deal_history.material");
      break;
    // The details of these events are in the reason, shown below the line
    case "part":
    case "install_info":
    case "install_status":
    case "install_urgent":
    case "delivery":
    case "handover":
    case "partial_departure":
      text = translate(`crm.deal_history.${entry.event}`);
      break;
    default:
      text = translate("crm.deal_history.stage", {
        from: stageLabel(entry.from_stage),
        to: stageLabel(entry.to_stage),
      });
  }

  return (
    <li className="text-sm">
      <span>{text}</span>
      <span className="ml-2 text-xs text-muted-foreground">
        {formatRelativeDate(entry.created_at, locale)}
        {author
          ? ` · ${translate("crm.deal_history.by", { name: author })}`
          : ""}
      </span>
      {entry.reason && (
        <p className="text-xs text-muted-foreground">«{entry.reason}»</p>
      )}
    </li>
  );
};
