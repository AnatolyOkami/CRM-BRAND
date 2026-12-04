import { hasSalesRole, type WorkingRole } from "../providers/commons/canAccess";
import type {
  DealMaterial,
  OrderLink,
  ProductionShop,
  ProductionStage,
  UploadedOrderFile,
} from "../types";

export interface ShopInfo {
  id: ProductionShop;
  labelKey: string;
  /** The group of the single board that shows the tasks of the workshop */
  groupId: "typography" | "wide-format" | "signs";
  /** The typography task carries the number of the order from the accounting system */
  hasOneCNumber: boolean;
  /** What the wide format and the signs make is mounted: they need an approximate date of the installation */
  needsInstallDate: boolean;
  role: WorkingRole;
}

export const SHOPS: ShopInfo[] = [
  {
    id: "typography",
    labelKey: "crm.shops.typography",
    groupId: "typography",
    hasOneCNumber: true,
    needsInstallDate: false,
    role: "shop_typography",
  },
  {
    id: "wide-format",
    labelKey: "crm.shops.wide_format",
    groupId: "wide-format",
    hasOneCNumber: false,
    needsInstallDate: true,
    role: "shop_wide_format",
  },
  {
    id: "signs",
    labelKey: "crm.shops.signs",
    groupId: "signs",
    hasOneCNumber: false,
    needsInstallDate: true,
    role: "shop_signs",
  },
];

export const getShop = (id: ProductionShop): ShopInfo =>
  SHOPS.find((shop) => shop.id === id) ?? SHOPS[0];

/**
 * A workshop employee moves the tasks of the own workshop; the sales people move them too (the workshop may
 * forget to), and the owner holds every role.
 */
export const canMoveShopTask = (
  roles: WorkingRole[] | undefined,
  shop: ProductionShop,
): boolean =>
  roles != null && (hasSalesRole(roles) || roles.includes(getShop(shop).role));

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

export interface SendFormValues {
  productName: string;
  oneCNumber: string;
  /** YYYY-MM-DD: the approximate day of the installation */
  installDate?: string;
}

/**
 * Validation of the sending. A file is not required (the workshops have other sources too) and the
 * payment is none of the workshop's business. The server validates the same rules again.
 */
export const validateSendForm = (
  shop: ShopInfo,
  values: SendFormValues,
): Record<string, string> => {
  const errors: Record<string, string> = {};
  if (!values.productName.trim()) errors.productName = "ra.validation.required";
  if (shop.hasOneCNumber && values.oneCNumber.trim().length > 40) {
    errors.oneCNumber = "crm.send_dialog.one_c_too_long";
  }
  if (shop.needsInstallDate && !values.installDate) {
    errors.installDate = "crm.send_dialog.install_date_required";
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

/**
 * The materials of one sending: what was ticked among the files and links of the deal, then what was
 * added in the form. The same file or link is sent once.
 */
export const mergeMaterials = (
  fromDeal: DealMaterial[],
  files: UploadedOrderFile[],
  links: OrderLink[],
): { files: UploadedOrderFile[]; links: OrderLink[] } => {
  const allFiles: UploadedOrderFile[] = [
    ...fromDeal
      .filter((item) => item.kind === "file" && item.file_path)
      .map((item) => ({
        path: item.file_path as string,
        name: item.file_name ?? (item.file_path as string),
        size: item.file_size ?? 0,
        type: item.mime_type ?? "",
      })),
    ...files,
  ];
  const allLinks: OrderLink[] = [
    ...fromDeal
      .filter((item) => item.kind === "link" && item.url)
      .map((item) => ({ url: item.url as string, label: item.label ?? "" })),
    ...links,
  ];
  return {
    files: allFiles.filter(
      (file, index) =>
        allFiles.findIndex((f) => f.path === file.path) === index,
    ),
    links: allLinks.filter(
      (link, index) => allLinks.findIndex((l) => l.url === link.url) === index,
    ),
  };
};

/**
 * The colors of a task card on the board: a task waiting for the workshop is red (the attention is
 * needed), a finished one has a green frame. The colors are pale on purpose.
 */
export const taskTone = (stage: ProductionStage): string =>
  stage === "ready"
    ? "border-emerald-400 border-l-emerald-500 bg-emerald-50 dark:border-emerald-700 dark:bg-emerald-950/30"
    : "border-rose-300 border-l-rose-400 bg-rose-50 dark:border-rose-800 dark:bg-rose-950/30";
