import { useQueryClient } from "@tanstack/react-query";
import {
  useDataProvider,
  useGetList,
  useGetOne,
  useNotify,
  useTranslate,
} from "ra-core";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

import { describeCommandError } from "../deals/boardUtils";
import {
  DealCommandError,
  newRequestKey,
} from "../providers/commons/dealCommands";
import type { CrmDataProvider } from "../providers/types";
import type {
  Deal,
  DealFinanceRow,
  OrderLink,
  ProductionShop,
  Task,
  UploadedOrderFile,
} from "../types";
import { toLocalInputValue } from "../deals/manualDeal";
import { MaterialsForm } from "./MaterialsForm";
import { getPaymentNeed, getShop, validateSendForm } from "./shops";

export interface SendTarget {
  deal: Deal;
  shop: ProductionShop;
  /** True for the explicit action "add a re-order": a further task of the workshop */
  reorder: boolean;
}

/**
 * The sending of a part of the deal to a workshop. The deal card does not move: the workshop gets a
 * copy of it with this task and these materials. Cancelling, or an error, changes nothing. The form
 * keeps one request key, so a double click or a retry gives one task.
 */
export const SendToShopDialog = ({
  target,
  onClose,
}: {
  target: SendTarget | null;
  onClose: () => void;
}) => (
  <Dialog open={target != null} onOpenChange={(open) => !open && onClose()}>
    <DialogContent className="max-h-9/10 overflow-y-auto lg:max-w-2xl">
      {target && (
        <SendForm
          key={`${target.deal.id}-${target.shop}-${target.reorder}`}
          target={target}
          onClose={onClose}
        />
      )}
    </DialogContent>
  </Dialog>
);

const SendForm = ({
  target,
  onClose,
}: {
  target: SendTarget;
  onClose: () => void;
}) => {
  const { deal, shop: shopId, reorder } = target;
  const shop = getShop(shopId);
  const translate = useTranslate();
  const notify = useNotify();
  const dataProvider = useDataProvider<CrmDataProvider>();
  const queryClient = useQueryClient();
  const requestKey = useRef(newRequestKey());

  const [productName, setProductName] = useState(deal.name);
  const [instructions, setInstructions] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [oneCNumber, setOneCNumber] = useState("");
  const [paymentDueAt, setPaymentDueAt] = useState("");
  const [files, setFiles] = useState<UploadedOrderFile[]>([]);
  const [links, setLinks] = useState<OrderLink[]>([]);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [touched, setTouched] = useState(false);

  // The money of the deal and the payment task that may already be there
  const { data: finance } = useGetOne<DealFinanceRow>("deals_finance", {
    id: deal.id,
  });
  const { data: openTasks } = useGetList<Task>("tasks", {
    pagination: { page: 1, perPage: 1 },
    sort: { field: "id", order: "ASC" },
    filter: { deal_id: deal.id, type: "payment", "done_date@is": null },
  });
  const existingDue = openTasks?.[0]?.due_date ?? null;
  const payment = getPaymentNeed(
    { amount: deal.amount ?? null },
    finance?.paid ?? 0,
    existingDue,
  );

  const errors = validateSendForm(
    shop,
    { productName, fileCount: files.length, oneCNumber, paymentDueAt },
    payment,
  );

  const onSubmit = async () => {
    setTouched(true);
    if (Object.keys(errors).length > 0 || submitting || uploading) return;
    setSubmitting(true);
    try {
      await dataProvider.sendToWorkshop({
        dealId: deal.id,
        shop: shopId,
        productName: productName.trim(),
        instructions: instructions.trim() || undefined,
        dueDate: dueDate || null,
        oneCNumber: shop.hasOneCNumber ? oneCNumber.trim() : undefined,
        files,
        links,
        paymentDueAt: paymentDueAt
          ? new Date(paymentDueAt).toISOString()
          : null,
        reorder,
        requestKey: requestKey.current,
      });
      notify("crm.send_dialog.done", {
        type: "success",
        messageArgs: { shop: translate(shop.labelKey) },
      });
      await Promise.all(
        [
          "deals",
          "production_orders",
          "production_order_materials",
          "deal_stage_history",
          "tasks",
        ].map((key) => queryClient.invalidateQueries({ queryKey: [key] })),
      );
      onClose();
    } catch (error: unknown) {
      const code = error instanceof DealCommandError ? error.code : "unknown";
      const view = describeCommandError(code);
      notify(code === "unknown" ? "crm.send_dialog.error" : view.messageKey, {
        type: view.conflict ? "warning" : "error",
        messageArgs: { code },
      });
      setSubmitting(false);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {translate(
            reorder ? "crm.send_dialog.title_reorder" : "crm.send_dialog.title",
            {
              shop: translate(shop.labelKey),
            },
          )}
        </DialogTitle>
      </DialogHeader>

      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="send-product">
            {translate("crm.handoff.product_name")} *
          </Label>
          <Input
            id="send-product"
            value={productName}
            placeholder={translate("crm.handoff.product_placeholder")}
            aria-invalid={touched && !!errors.productName}
            onChange={(event) => setProductName(event.target.value)}
          />
          {touched && errors.productName && (
            <p className="text-xs text-destructive">
              {translate(errors.productName)}
            </p>
          )}
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="send-instructions">
            {translate("crm.send_dialog.comment")}
          </Label>
          <Textarea
            id="send-instructions"
            rows={3}
            value={instructions}
            onChange={(event) => setInstructions(event.target.value)}
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="send-due">
              {translate("crm.handoff.due_date")}
            </Label>
            <Input
              id="send-due"
              type="date"
              value={dueDate}
              onChange={(event) => setDueDate(event.target.value)}
            />
          </div>
          {shop.hasOneCNumber && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="send-one-c">
                {translate("crm.send_dialog.one_c_number")}
              </Label>
              <Input
                id="send-one-c"
                value={oneCNumber}
                maxLength={40}
                aria-invalid={touched && !!errors.oneCNumber}
                onChange={(event) => setOneCNumber(event.target.value)}
              />
              {touched && errors.oneCNumber && (
                <p className="text-xs text-destructive">
                  {translate(errors.oneCNumber)}
                </p>
              )}
            </div>
          )}
        </div>

        <p className="text-xs text-muted-foreground">
          {translate(
            shop.fileRequired
              ? "crm.send_dialog.file_hint_required"
              : "crm.send_dialog.file_hint_optional",
          )}
        </p>
        <MaterialsForm
          dealId={deal.id}
          files={files}
          links={links}
          filesRequired={shop.fileRequired}
          filesError={touched ? errors.files : undefined}
          onFilesChange={setFiles}
          onLinksChange={setLinks}
          onUploadingChange={setUploading}
        />

        {payment.needed && (
          <div className="flex flex-col gap-1.5 rounded-md border border-amber-300 bg-amber-50 p-3 dark:bg-amber-950/30">
            <Label htmlFor="send-payment">
              {translate("crm.send_dialog.payment_due")}
              {payment.existingDueAt ? "" : " *"}
            </Label>
            <p className="text-xs text-muted-foreground">
              {translate(
                payment.existingDueAt
                  ? "crm.send_dialog.payment_hint_existing"
                  : "crm.send_dialog.payment_hint",
              )}
            </p>
            <Input
              id="send-payment"
              type="datetime-local"
              min={toLocalInputValue(new Date())}
              value={paymentDueAt}
              aria-invalid={touched && !!errors.paymentDueAt}
              onChange={(event) => setPaymentDueAt(event.target.value)}
            />
            {touched && errors.paymentDueAt && (
              <p className="text-xs text-destructive">
                {translate(errors.paymentDueAt)}
              </p>
            )}
          </div>
        )}
      </div>

      <DialogFooter>
        <Button variant="outline" onClick={onClose} disabled={submitting}>
          {translate("ra.action.cancel")}
        </Button>
        <Button
          onClick={() => void onSubmit()}
          disabled={submitting || uploading}
        >
          {translate("crm.send_dialog.submit", {
            shop: translate(shop.labelKey),
          })}
        </Button>
      </DialogFooter>
    </>
  );
};
