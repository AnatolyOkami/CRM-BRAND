import type { Identifier } from "ra-core";

import type {
  NoteFile,
  OrderLink,
  ProductionShop,
  ProductionStage,
  UploadedOrderFile,
} from "../../types";

/**
 * Error raised by the deal commands (claim, transition, assign, create).
 * `code` is the machine readable message of the database, e.g. deal_already_assigned.
 */
export class DealCommandError extends Error {
  code: string;
  status?: number;

  constructor(code: string, status?: number) {
    super(code);
    this.name = "DealCommandError";
    this.code = code;
    this.status = status;
  }
}

/** Codes after which the board must reload its data: somebody else changed the deal first. */
export const isConflictCode = (code: string) =>
  code === "deal_already_assigned" ||
  code === "deal_version_conflict" ||
  code === "deal_not_found";

/** One key per user action: a retry or a double submit of the same action is executed once. */
export const newRequestKey = (): string => crypto.randomUUID();

export type TransitionDealParams = {
  dealId: Identifier;
  expectedVersion: number;
  toStage: string;
  /** The card that must follow the moved one in the target column. */
  beforeDealId?: Identifier | null;
  reason?: string;
  requestKey?: string;
};

export type CallResultParams = {
  dealId: Identifier;
  /** How the call went */
  result: string;
  /** What was agreed with the customer */
  agreements?: string;
  /** ISO moment of the call back: a task for the manager is planned for it */
  recallAt?: string | null;
  requestKey?: string;
};

export type SetDealSourceParams = {
  dealId: Identifier;
  expectedVersion: number;
  source: string;
  requestKey?: string;
};

export type SaveLeadPartnerParams = {
  /** null creates a new partner */
  id: Identifier | null;
  name: string;
  kind: "partner" | "website";
  source: string;
  isActive: boolean;
  /** The office of a new partner; needed from somebody who works for every office */
  officeId?: Identifier | null;
};

/** The signing secret is present only when a website connection has just been created. */
export type SavedLeadPartner = {
  id: Identifier;
  code: string;
  kind: "partner" | "website";
  secret: string | null;
};

export type SaveLeadSourceParams = {
  code: string;
  label: string;
  isActive: boolean;
  position: number;
};

export type AssignDealParams = {
  dealId: Identifier;
  expectedVersion: number;
  /** null returns the deal to the shared queue */
  toSalesId: Identifier | null;
  reason?: string;
  requestKey?: string;
};

export type SendToWorkshopParams = {
  dealId: Identifier;
  shop: ProductionShop;
  productName: string;
  instructions?: string;
  dueDate?: string | null;
  /** The number of the order in the accounting system: a typography task only */
  oneCNumber?: string;
  files: UploadedOrderFile[];
  links: OrderLink[];
  /** ISO moment of the task "get the payment": asked while the deal is not paid in full */
  paymentDueAt?: string | null;
  /** True adds a further task to a workshop that already has one */
  reorder?: boolean;
  /** Approximate installation day (YYYY-MM-DD): required for the wide format and signs workshops */
  installDate?: string | null;
  requestKey?: string;
};

export type AddDealMaterialParams =
  | { dealId: Identifier; kind: "link"; url: string; label?: string }
  | { dealId: Identifier; kind: "file"; file: UploadedOrderFile };

export type TransitionOrderParams = {
  orderId: Identifier;
  expectedVersion: number;
  toStage: ProductionStage;
  requestKey?: string;
};

/** Result of a workshop transition: notified is true when the manager got a notification. */
export type OrderTransitionResult = {
  order_id: Identifier;
  version: number;
  stage: ProductionStage;
  notified: boolean;
  replayed: boolean;
};

export type PaymentParams = {
  dealId: Identifier;
  kind: "payment" | "refund";
  /** Whole rubles */
  amount: number;
  paidAt?: string;
  comment?: string;
  requestKey?: string;
};

/** Filters of the totals: the same ones the table uses. */
export type FinanceSummaryArgs = {
  stages: string[] | null;
  salesId: Identifier | null;
  closingFrom: string | null;
  closingTo: string | null;
  /** null adds up every office the caller may see */
  officeId: Identifier | null;
};

export type SaveDealPartParams = {
  dealId: Identifier;
  /** null adds a new part */
  id?: Identifier | null;
  name?: string;
  approved?: boolean;
  clientLayout?: boolean;
};

export type InstallInfoParams = {
  dealId: Identifier;
  address?: string;
  when?: string;
  contactName?: string;
  contactPhone?: string;
  /** The agreed day (YYYY-MM-DD) and hour (HH:MM) of the installation */
  date?: string | null;
  time?: string | null;
};

export type SetResponsibleParams = {
  dealId: Identifier;
  expectedVersion: number;
  salesId: Identifier;
  requestKey?: string;
};

export type AddOrderNoteParams = {
  orderId: Identifier;
  body?: string;
  forInstaller?: boolean;
  files?: NoteFile[];
};
