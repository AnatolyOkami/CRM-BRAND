import { useQueryClient } from "@tanstack/react-query";
import { ChevronDown, PhoneCall } from "lucide-react";
import {
  useDataProvider,
  useGetOne,
  useNotify,
  useTranslate,
  type Identifier,
} from "ra-core";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import { useLeadSources } from "../leads/useLeadSources";
import { hasSalesRole } from "../providers/commons/canAccess";
import {
  DealCommandError,
  newRequestKey,
} from "../providers/commons/dealCommands";
import type { CrmDataProvider } from "../providers/types";
import type { Deal, LeadPartner } from "../types";
import { describeCommandError } from "./boardUtils";
import { CallResultDialog } from "./CallResultDialog";
import { DealContactFact } from "./DealContactFact";
import { useGetIdentity } from "ra-core";
import { useState } from "react";

const UTM_LABELS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
] as const;

/**
 * The cells of the grid of the card about the origin of the lead: the source (a click on its name lets any manager
 * clarify it), the partner who sent it, the UTM labels, and the button with which the manager records a call.
 */
export const DealIntake = ({ deal }: { deal: Deal }) => {
  const translate = useTranslate();
  const notify = useNotify();
  const queryClient = useQueryClient();
  const dataProvider = useDataProvider<CrmDataProvider>();
  const { identity } = useGetIdentity();
  const { labelOf, selectableFor } = useLeadSources();
  const [callOpen, setCallOpen] = useState(false);
  const canSell = hasSalesRole(identity?.roles);
  const closed = ["won", "lost"].includes(deal.stage);

  const changeSource = async (source: string) => {
    try {
      await dataProvider.setDealSource({
        dealId: deal.id,
        expectedVersion: deal.version,
        source,
        requestKey: newRequestKey(),
      });
      notify("crm.intake.source_changed", { type: "success" });
    } catch (error: unknown) {
      const code = error instanceof DealCommandError ? error.code : "unknown";
      const view = describeCommandError(code);
      notify(view.messageKey, {
        type: view.conflict ? "warning" : "error",
        messageArgs: { code },
      });
    } finally {
      await Promise.all(
        ["deals", "deal_stage_history"].map((key) =>
          queryClient.invalidateQueries({ queryKey: [key] }),
        ),
      );
    }
  };

  const utm = deal.utm
    ? UTM_LABELS.filter((key) => deal.utm?.[key]).map(
        (key) => `${key}=${deal.utm?.[key]}`,
      )
    : [];
  const caption = translate("resources.deals.fields.source");
  const sourceLabel = labelOf(deal.source);
  const others = selectableFor(deal.source).filter(
    (source) => source.code !== deal.source,
  );

  return (
    <>
      <div className="flex min-w-0 flex-col">
        <span className="text-xs tracking-wide text-muted-foreground">
          {caption}
        </span>
        {canSell && !deal.archived_at && others.length > 0 ? (
          // The name of the source is the control: a click opens the list of the other sources
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <button
                  type="button"
                  aria-label={`${caption}: ${translate("crm.intake.change_source")}`}
                  className="-mx-1 flex items-center gap-1 rounded px-1 text-left text-sm hover:bg-muted"
                />
              }
            >
              {sourceLabel}
              <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {others.map((source) => (
                <DropdownMenuItem
                  key={source.code}
                  onClick={() => void changeSource(source.code)}
                >
                  {source.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <span className="text-sm">{sourceLabel}</span>
        )}
      </div>
      {deal.partner_id != null && <PartnerName id={deal.partner_id} />}
      <DealContactFact ids={deal.contact_ids} />
      {utm.length > 0 && (
        <div className="flex min-w-0 flex-col">
          <span className="text-xs tracking-wide text-muted-foreground">
            UTM
          </span>
          <span className="break-words text-sm">{utm.join(", ")}</span>
        </div>
      )}
      {canSell && deal.sales_id != null && !closed && !deal.archived_at && (
        <div className="col-span-full">
          <Button variant="outline" size="sm" onClick={() => setCallOpen(true)}>
            <PhoneCall className="mr-1 h-4 w-4" />
            {translate("crm.board.call_result")}
          </Button>
          <CallResultDialog
            deal={callOpen ? deal : null}
            onClose={() => setCallOpen(false)}
          />
        </div>
      )}
    </>
  );
};

const PartnerName = ({ id }: { id: Identifier }) => {
  const translate = useTranslate();
  const { data } = useGetOne<LeadPartner>("lead_partners", { id });
  return (
    <div className="flex min-w-0 flex-col">
      <span className="text-xs tracking-wide text-muted-foreground">
        {translate("crm.intake.partner")}
      </span>
      <span className="text-sm">{data?.name ?? "…"}</span>
    </div>
  );
};
