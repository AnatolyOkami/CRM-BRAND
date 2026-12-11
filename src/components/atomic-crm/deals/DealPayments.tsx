import { useQueryClient } from "@tanstack/react-query";
import {
  useDataProvider,
  useGetList,
  useGetOne,
  useLocaleState,
  useNotify,
  useTranslate,
  type Identifier,
} from "ra-core";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";

import { formatRub, getBalanceView } from "../analytics/financeUtils";
import { useGetSalesName } from "../sales/useGetSalesName";
import {
  DealCommandError,
  newRequestKey,
} from "../providers/commons/dealCommands";
import type { CrmDataProvider } from "../providers/types";
import type { Deal, DealFinanceRow, DealPayment } from "../types";
import { describeCommandError } from "./boardUtils";
import { InlineDealField } from "./InlineDealField";
import { toLocalInputValue } from "./manualDeal";
import { parseInlineValue } from "./inlineValue";
import { PaymentDialog, type PaymentKind } from "./PaymentDialog";

/** Money of the deal: amount, paid, balance and the history of payments and refunds. */
export const DealPayments = ({
  dealId,
  deal,
}: {
  dealId: Identifier;
  deal: Deal;
}) => {
  const translate = useTranslate();
  const [kind, setKind] = useState<PaymentKind | null>(null);
  const { data: finance } = useGetOne<DealFinanceRow>("deals_finance", {
    id: dealId,
  });
  const { data: payments } = useGetList<DealPayment>("deal_payments", {
    filter: { deal_id: dealId },
    sort: { field: "id", order: "DESC" },
    pagination: { page: 1, perPage: 100 },
  });

  if (!finance) return null;
  const balance = getBalanceView(finance.balance);

  return (
    <section
      aria-label={translate("crm.payments.title")}
      className="flex flex-col gap-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">
          {translate("crm.payments.title")}
        </h3>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => setKind("payment")}
          >
            {translate("crm.payments.add_payment")}
          </Button>
          <Button size="sm" variant="outline" onClick={() => setKind("refund")}>
            {translate("crm.payments.add_refund")}
          </Button>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {/* A click on the amount of the deal or on the paid sum lets the manager type it where it is shown */}
        <InlineDealField
          deal={deal}
          field="amount"
          kind="number"
          label={translate("crm.payments.deal_amount")}
          canEdit={!deal.archived_at}
          display={
            <span className="underline decoration-dotted underline-offset-4">
              {finance.amount == null
                ? translate("crm.payments.unknown_amount")
                : formatRub(finance.amount)}
            </span>
          }
        />
        <PaidField dealId={dealId} paid={finance.paid} />
        <Fact
          label={translate("crm.payments.balance")}
          value={
            balance.kind === "unknown"
              ? "—"
              : balance.kind === "overpaid"
                ? translate("crm.payments.overpaid", {
                    amount: formatRub(balance.value),
                  })
                : formatRub(balance.kind === "due" ? balance.value : 0)
          }
        />
      </div>
      {payments && payments.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {translate("crm.payments.empty")}
        </p>
      ) : (
        <ul className="flex flex-col gap-1">
          {(payments ?? []).map((payment) => (
            <PaymentRow key={payment.id} payment={payment} />
          ))}
        </ul>
      )}
      <PaymentDialog
        dealId={dealId}
        kind={kind}
        onClose={() => setKind(null)}
      />
    </section>
  );
};

const PaymentRow = ({ payment }: { payment: DealPayment }) => {
  const translate = useTranslate();
  const [locale = "ru"] = useLocaleState();
  const author = useGetSalesName(payment.created_by ?? undefined, {
    enabled: payment.created_by != null,
  });
  const sign = payment.kind === "refund" ? "−" : "+";
  return (
    <li className="flex flex-wrap items-baseline gap-x-3 text-sm">
      <span
        className={`font-medium ${payment.kind === "refund" ? "text-destructive" : ""}`}
      >
        {sign}
        {formatRub(payment.amount)}
      </span>
      <span>{translate(`crm.payments.kind.${payment.kind}`)}</span>
      <span className="text-xs text-muted-foreground">
        {new Date(`${payment.paid_at}T00:00:00`).toLocaleDateString(locale)}
        {author ? ` · ${translate("crm.payments.by", { name: author })}` : ""}
      </span>
      {payment.comment && (
        <span className="text-xs text-muted-foreground">
          «{payment.comment}»
        </span>
      )}
    </li>
  );
};

const Fact = ({ label, value }: { label: string; value: string }) => (
  <div className="flex flex-col">
    <span className="text-xs tracking-wide text-muted-foreground">{label}</span>
    <span className="text-sm">{value}</span>
  </div>
);

/**
 * The paid sum: a click turns it into an input where the manager types how much is paid in all. The difference is
 * recorded as a payment (or, when the new sum is lower, as a refund), so the history of the money stays complete.
 */
const PaidField = ({ dealId, paid }: { dealId: Identifier; paid: number }) => {
  const translate = useTranslate();
  const notify = useNotify();
  const queryClient = useQueryClient();
  const dataProvider = useDataProvider<CrmDataProvider>();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing) inputRef.current?.select();
  }, [editing]);

  const save = async () => {
    setEditing(false);
    const total = parseInlineValue("number", text);
    if (typeof total !== "number" || !Number.isInteger(total)) {
      notify("crm.inline.invalid", { type: "warning" });
      return;
    }
    const difference = total - paid;
    if (difference === 0 || saving) return;
    setSaving(true);
    try {
      await dataProvider.registerPayment({
        dealId,
        kind: difference > 0 ? "payment" : "refund",
        amount: Math.abs(difference),
        paidAt: toLocalInputValue(new Date()).slice(0, 10),
        comment: translate("crm.payments.corrected_total"),
        requestKey: newRequestKey(),
      });
      notify("crm.payments.created", { type: "success" });
      await Promise.all(
        ["deal_payments", "deals_finance"].map((key) =>
          queryClient.invalidateQueries({ queryKey: [key] }),
        ),
      );
    } catch (error: unknown) {
      const code = error instanceof DealCommandError ? error.code : "unknown";
      const view = describeCommandError(code);
      notify(code === "unknown" ? "crm.payments.error" : view.messageKey, {
        type: "error",
        messageArgs: { code },
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex min-w-0 flex-col">
      <span className="text-xs tracking-wide text-muted-foreground">
        {translate("crm.payments.paid")}
      </span>
      {editing ? (
        <input
          ref={inputRef}
          value={text}
          inputMode="decimal"
          aria-label={translate("crm.payments.paid")}
          className="h-9 w-full min-w-0 rounded-md border bg-background px-2 text-sm"
          onChange={(event) => setText(event.target.value)}
          onBlur={() => void save()}
          onKeyDown={(event) => {
            if (event.key === "Enter") void save();
            if (event.key === "Escape") setEditing(false);
          }}
        />
      ) : (
        <button
          type="button"
          title={translate("crm.inline.click_to_edit")}
          className="-mx-1 rounded px-1 text-left text-sm hover:bg-muted focus-visible:bg-muted"
          onClick={() => {
            setText(String(paid));
            setEditing(true);
          }}
        >
          <span className="underline decoration-dotted underline-offset-4">
            {formatRub(paid)}
          </span>
        </button>
      )}
    </div>
  );
};
