import { useQueryClient } from "@tanstack/react-query";
import { useDataProvider, useGetList, useNotify, useTranslate } from "ra-core";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
  DealMaterial,
  OrderLink,
  ProductionShop,
  UploadedOrderFile,
} from "../types";
import { formatSize } from "./formatSize";
import { MaterialsForm } from "./MaterialsForm";
import { getShop, mergeMaterials, validateSendForm } from "./shops";

export interface SendTarget {
  deal: Deal;
  shop: ProductionShop;
  /** True for the explicit action "add a re-order": a further task of the workshop */
  reorder: boolean;
}

/**
 * The sending of a part of the deal to a workshop. The deal card does not move: the workshop gets a
 * copy of it with this task and the materials that were chosen for it. Nothing about the payment is
 * asked here: it is none of the workshop's business. Cancelling, or an error, changes nothing. The form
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
    <DialogContent className="max-h-[92dvh] overflow-y-auto lg:max-w-2xl">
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
  const [installDate, setInstallDate] = useState(deal.install_date ?? "");
  const [oneCNumber, setOneCNumber] = useState("");
  const [files, setFiles] = useState<UploadedOrderFile[]>([]);
  const [links, setLinks] = useState<OrderLink[]>([]);
  const [chosen, setChosen] = useState<ReadonlySet<string | number>>(new Set());
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [touched, setTouched] = useState(false);

  // What is already in the deal: any of it can be sent to this workshop with a tick
  const { data: dealMaterials = [] } = useGetList<DealMaterial>(
    "deal_materials",
    {
      filter: { deal_id: deal.id },
      pagination: { page: 1, perPage: 200 },
      sort: { field: "id", order: "ASC" },
    },
  );

  const errors = validateSendForm(shop, {
    productName,
    oneCNumber,
    installDate,
  });

  const toggle = (id: string | number) =>
    setChosen((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const onSubmit = async () => {
    setTouched(true);
    if (Object.keys(errors).length > 0 || submitting || uploading) return;
    setSubmitting(true);
    const merged = mergeMaterials(
      dealMaterials.filter((item) => chosen.has(item.id)),
      files,
      links,
    );
    try {
      await dataProvider.sendToWorkshop({
        dealId: deal.id,
        shop: shopId,
        productName: productName.trim(),
        instructions: instructions.trim() || undefined,
        dueDate: dueDate || null,
        oneCNumber: shop.hasOneCNumber ? oneCNumber.trim() : undefined,
        files: merged.files,
        links: merged.links,
        reorder,
        installDate: shop.needsInstallDate ? installDate : null,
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

  const dealFiles = dealMaterials.filter((item) => item.kind === "file");
  const dealLinks = dealMaterials.filter((item) => item.kind === "link");

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {translate(
            reorder ? "crm.send_dialog.title_reorder" : "crm.send_dialog.title",
            { shop: translate(shop.labelKey) },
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
            className="max-h-40"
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
          {shop.needsInstallDate && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="send-install-date">
                {translate("crm.send_dialog.install_date")} *
              </Label>
              <Input
                id="send-install-date"
                type="date"
                value={installDate}
                min="2000-01-01"
                max="2100-12-31"
                aria-invalid={touched && !!errors.installDate}
                onChange={(event) => setInstallDate(event.target.value)}
              />
              {touched && errors.installDate && (
                <p className="text-xs text-destructive">
                  {translate(errors.installDate)}
                </p>
              )}
            </div>
          )}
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
          {translate("crm.send_dialog.materials_hint")}
        </p>

        {dealMaterials.length > 0 && (
          <fieldset className="flex flex-col gap-2 rounded-md border bg-card p-3">
            <legend className="px-1 text-sm font-medium">
              {translate("crm.send_dialog.from_deal")}
            </legend>
            <ul className="flex flex-col gap-1">
              {[...dealFiles, ...dealLinks].map((item) => (
                <li key={item.id}>
                  <label className="flex cursor-pointer items-center gap-2 text-sm">
                    <Checkbox
                      checked={chosen.has(item.id)}
                      onCheckedChange={() => toggle(item.id)}
                    />
                    <span className="min-w-0 truncate">
                      {item.kind === "file"
                        ? item.file_name
                        : item.label || item.url}
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {item.kind === "file"
                        ? item.file_size
                          ? formatSize(item.file_size)
                          : translate("crm.handoff.files")
                        : translate("crm.handoff.links")}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
        )}

        <MaterialsForm
          dealId={deal.id}
          files={files}
          links={links}
          onFilesChange={setFiles}
          onLinksChange={setLinks}
          onUploadingChange={setUploading}
        />
      </div>

      <DialogFooter className="sticky bottom-0 -mx-6 -mb-6 border-t bg-background px-6 py-3">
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
