import type { WorkingRole } from "../providers/commons/canAccess";
import type { ProductionShop, ProductionStage } from "../types";

export interface ShopInfo {
  id: ProductionShop;
  labelKey: string;
  /** The group of the single board that shows the tasks of the workshop */
  groupId: "typography" | "wide-format" | "signs";
  /** Wide format printing and signs take no task without the file with the sizes and the specification */
  fileRequired: boolean;
  /** The typography task carries the number of the order from the accounting system */
  hasOneCNumber: boolean;
  role: WorkingRole;
}

export const SHOPS: ShopInfo[] = [
  {
    id: "typography",
    labelKey: "crm.shops.typography",
    groupId: "typography",
    fileRequired: false,
    hasOneCNumber: true,
    role: "shop_typography",
  },
  {
    id: "wide-format",
    labelKey: "crm.shops.wide_format",
    groupId: "wide-format",
    fileRequired: true,
    hasOneCNumber: false,
    role: "shop_wide_format",
  },
  {
    id: "signs",
    labelKey: "crm.shops.signs",
    groupId: "signs",
    fileRequired: true,
    hasOneCNumber: false,
    role: "shop_signs",
  },
];

export const getShop = (id: ProductionShop): ShopInfo =>
  SHOPS.find((shop) => shop.id === id) ?? SHOPS[0];

/** The owner holds every role; a workshop employee moves only the tasks of the own workshop. */
export const canMoveShopTask = (
  roles: WorkingRole[] | undefined,
  shop: ProductionShop,
): boolean =>
  roles != null &&
  (roles.includes("owner") || roles.includes(getShop(shop).role));

/** From the order stage on, whatever the design stage: an agreed part may go before the rest is ready. */
const SEND_STAGES = [
  "order",
  "design-task",
  "design-in-progress",
  "design-ready",
  "approval",
  "approved",
  "contract-signed",
];

export const canSendToWorkshop = (stage: string): boolean =>
  SEND_STAGES.includes(stage);

export interface PaymentNeed {
  /** The deal is not paid in full: the sending asks for the moment of the task "get the payment" */
  needed: boolean;
  /** The moment of the task that is already there: the sending reuses it and may move the date */
  existingDueAt: string | null;
}

export const getPaymentNeed = (
  deal: { amount: number | null },
  paid: number,
  openTaskDueAt: string | null,
): PaymentNeed => ({
  needed: deal.amount == null || paid < deal.amount,
  existingDueAt: openTaskDueAt,
});

export interface SendFormValues {
  productName: string;
  fileCount: number;
  oneCNumber: string;
  paymentDueAt: string;
}

/**
 * Validation of the sending. The server validates the same rules again: this only gives the
 * answer next to the field instead of after the round trip.
 */
export const validateSendForm = (
  shop: ShopInfo,
  values: SendFormValues,
  payment: PaymentNeed,
): Record<string, string> => {
  const errors: Record<string, string> = {};
  if (!values.productName.trim()) errors.productName = "ra.validation.required";
  if (shop.fileRequired && values.fileCount === 0) {
    errors.files = "crm.send_dialog.file_required";
  }
  if (shop.hasOneCNumber && values.oneCNumber.trim().length > 40) {
    errors.oneCNumber = "crm.send_dialog.one_c_too_long";
  }
  if (payment.needed && !payment.existingDueAt && !values.paymentDueAt) {
    errors.paymentDueAt = "crm.send_dialog.payment_due_required";
  }
  return errors;
};

/** The id of the droppable area of a workshop column: a task moves only inside the pair of its workshop. */
export const shopDroppableId = (
  shop: ProductionShop,
  stage: ProductionStage,
): string => `shop:${shop}:${stage}`;

export const parseShopDroppableId = (
  id: string,
): { shop: ProductionShop; stage: ProductionStage } | null => {
  const [prefix, shop, stage] = id.split(":");
  if (prefix !== "shop" || !shop || !stage) return null;
  return { shop: shop as ProductionShop, stage: stage as ProductionStage };
};
