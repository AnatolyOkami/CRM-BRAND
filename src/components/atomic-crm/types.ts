import type { Identifier, RaRecord } from "ra-core";
import type { ComponentType } from "react";

import type {
  COMPANY_CREATED,
  CONTACT_CREATED,
  CONTACT_NOTE_CREATED,
  DEAL_CREATED,
  DEAL_NOTE_CREATED,
} from "./consts";

export type SignUpData = {
  email: string;
  password: string;
  first_name: string;
  last_name: string;
};

export type SalesFormData = {
  avatar?: string;
  email: string;
  secondary_emails?: string[];
  password?: string;
  first_name: string;
  last_name: string;
  administrator: boolean;
  disabled: boolean;
};

/** An office (brand) of the company: it has its own people and deals, the workshops are shared. */
export type Office = {
  code: string;
  name: string;
  position: number;
  is_active: boolean;
} & Pick<RaRecord, "id">;

export type Sale = {
  /** The office of the person; empty for somebody who works for every office */
  office_id?: Identifier | null;
  first_name: string;
  last_name: string;
  administrator: boolean;
  avatar?: RAFile;
  disabled?: boolean;
  user_id: string;

  /**
   * This is a copy of the user's email, to make it easier to handle by react admin
   * DO NOT UPDATE this field directly, it should be updated by the backend
   */
  email: string;

  secondary_emails?: string[];

  /**
   * This is used by the fake rest provider to store the password
   * DO NOT USE this field in your code besides the fake rest provider
   * @deprecated
   */
  password?: string;
} & Pick<RaRecord, "id">;

export type Company = {
  name: string;
  logo: RAFile;
  sector: string;
  size: 1 | 10 | 50 | 250 | 500;
  linkedin_url: string;
  website: string;
  phone_number: string;
  address: string;
  zipcode: string;
  city: string;
  state_abbr: string;
  sales_id?: Identifier;
  created_at: string;
  description: string;
  revenue: string;
  tax_identifier: string;
  country: string;
  context_links?: string[];
  nb_contacts?: number;
  nb_deals?: number;
} & Pick<RaRecord, "id">;

export type EmailAndType = {
  email: string;
  type: "Work" | "Home" | "Other";
};

export type PhoneNumberAndType = {
  number: string;
  type: "Work" | "Home" | "Other";
};

export type Contact = {
  first_name: string;
  last_name: string;
  title: string;
  company_id?: Identifier | null;
  email_jsonb: EmailAndType[];
  avatar?: Partial<RAFile>;
  linkedin_url?: string | null;
  first_seen: string;
  last_seen: string;
  has_newsletter: boolean;
  tags: number[];
  gender: string;
  sales_id?: Identifier;
  status: string;
  background: string;
  phone_jsonb: PhoneNumberAndType[];
  nb_tasks?: number;
  company_name?: string;
} & Pick<RaRecord, "id">;

export type ContactNote = {
  contact_id: Identifier;
  text: string;
  date: string;
  sales_id: Identifier;
  status: string;
  attachments?: AttachmentNote[];
} & Pick<RaRecord, "id">;

export type Deal = {
  office_id: Identifier;
  name: string;
  company_id: Identifier;
  contact_ids: Identifier[];
  categories: string[];
  stage: string;
  description: string;
  amount: number;
  created_at: string;
  updated_at: string;
  archived_at?: string;
  expected_closing_date: string | null;
  // null while the deal waits in the shared queue
  sales_id: Identifier | null;
  index: number;
  source: DealSource;
  received_at: string;
  first_response_due_at: string | null;
  first_responded_at: string | null;
  // optimistic lock used by the deal commands
  version: number;
  lost_reason?: string | null;
  is_historical?: boolean;
  // Contracts are no longer a step of the process; the data of old deals stays readable
  contract_signed_at?: string | null;
  contract_link?: string | null;
  // The mark of the card after the first sending to production (the card does not move)
  sent_to_production_at?: string | null;
  // The designer who took the design task
  designer_id?: Identifier | null;
  // What is agreed about the installation: every field may be empty
  install_address?: string | null;
  install_when?: string | null;
  install_date?: string | null;
  install_time?: string | null;
  install_contact_name?: string | null;
  install_contact_phone?: string | null;
  /** null means "to plan" */
  install_status?: InstallStatus | null;
  install_urgent?: boolean;
  installer_id?: Identifier | null;
  install_planned_at?: string | null;
  // Leads that came through a partner link or the website
  partner_id?: Identifier | null;
  utm?: Record<string, string> | null;
} & Pick<RaRecord, "id">;

export type ProductionStage = "in-progress" | "ready";

/** The workshops: each deal can be sent to any of them. */
export type ProductionShop = "typography" | "wide-format" | "signs";

/**
 * A task of a workshop: a copy of the deal card for one workshop, with its own materials.
 * It holds no price and no contact of the customer.
 */
export type ProductionOrder = {
  office_id: Identifier;
  deal_id: Identifier;
  shop: ProductionShop;
  /** 1 for the first task of the deal in the workshop, 2 and more for the re-orders */
  sequence: number;
  one_c_number: string | null;
  stage: ProductionStage;
  product_name: string;
  instructions: string | null;
  due_date: string | null;
  customer_name: string;
  files_count: number;
  links_count: number;
  version: number;
  ready_cycle: number;
  ready_at: string | null;
  ready_by: Identifier | null;
  /** The employee of the workshop who does the task */
  assignee_id?: Identifier | null;
  /** How many notes were written on the task */
  notes_count?: number;
  /** Mounted by the installer or picked up by the customer; the typography is picked up by default */
  delivery?: OrderDelivery;
  /** When the manager handed the pickup task over to the customer */
  handed_over_at?: string | null;
  created_at: string;
  updated_at: string;
} & Pick<RaRecord, "id">;

/** A note of a workshop on its task: a text and files, optionally for the installer. */
export type OrderNote = {
  order_id: Identifier;
  author_id: Identifier | null;
  body: string;
  for_installer: boolean;
  files: NoteFile[];
  created_at: string;
} & Pick<RaRecord, "id">;

export type NoteFile = {
  path: string;
  name: string;
  size?: number | null;
  type?: string | null;
};

export type InstallStatus = "to-plan" | "planned" | "done";

export type OrderDelivery = "install" | "pickup";

/** A person of the company with the working roles: the names of the dropdowns. */
export type StaffMember = {
  id: Identifier;
  office_id?: Identifier | null;
  first_name: string;
  last_name: string;
  roles: StaffRole[];
};

/** A job of the installers: a deal that went to the workshops, with what is ready. */
export type InstallJob = {
  deal_id: Identifier;
  office_id: Identifier;
  name: string;
  install_status: InstallStatus;
  install_address: string | null;
  install_when: string | null;
  install_date: string | null;
  install_time: string | null;
  install_contact_name: string | null;
  install_contact_phone: string | null;
  installer_id: Identifier | null;
  installer_name: string | null;
  planned_at: string | null;
  /** An urgent job is red; who set it and when */
  urgent: boolean;
  urgent_at: string | null;
  urgent_by: string | null;
  /** The items to mount (the pickup tasks are not here) */
  orders: {
    id: Identifier;
    shop: ProductionShop;
    stage: ProductionStage;
    product_name: string;
  }[];
  /** The departures with a part of the kit, confirmed by the manager */
  departures: {
    id: Identifier;
    order_ids: Identifier[];
    reason: string;
    confirmed_by: string | null;
    created_at: string;
  }[];
  notes: {
    id: Identifier;
    order_id: Identifier;
    shop: ProductionShop;
    body: string;
    files: NoteFile[];
    author: string | null;
    created_at: string;
  }[];
};

export type OrderMaterial = {
  order_id: Identifier;
  kind: "file" | "link";
  label: string | null;
  url: string | null;
  file_path: string | null;
  file_name: string | null;
  file_size: number | null;
  mime_type: string | null;
} & Pick<RaRecord, "id">;

/** A file or a link of the deal itself, added at any stage of the pipeline. */
export type DealMaterial = {
  deal_id: Identifier;
  kind: "file" | "link";
  label: string | null;
  url: string | null;
  file_path: string | null;
  file_name: string | null;
  file_size: number | null;
  mime_type: string | null;
  created_by: Identifier | null;
  created_at: string;
} & Pick<RaRecord, "id">;

/** A file already uploaded to the private bucket, ready to be attached to a sending. */
export type UploadedOrderFile = {
  path: string;
  name: string;
  size: number;
  type: string;
};

export type OrderLink = { url: string; label: string };

/** A part of an order that is approved apart from the others (business cards, a sign...). */
export type DealPart = {
  deal_id: Identifier;
  name: string;
  /** The customer brought a ready layout */
  client_layout: boolean;
  approved: boolean;
  approved_at: string | null;
  approved_by: Identifier | null;
  created_at: string;
} & Pick<RaRecord, "id">;

export type NotificationEvent = {
  recipient_sales_id: Identifier;
  kind: "order_ready" | "design_ready" | "install_done";
  /** The task of the workshop; a notification about the design has none */
  order_id: Identifier | null;
  deal_id: Identifier;
  ready_cycle: number;
  payload: {
    order_number: number;
    deal_name?: string;
    shop?: ProductionShop;
    customer_name: string;
    product_name: string;
  };
  created_at: string;
  opened_at: string | null;
  acknowledged_at: string | null;
} & Pick<RaRecord, "id">;

/** A code of lead_sources: the list is edited by the administrator, so it is not a closed union. */
export type DealSource = string;

/** A source of leads. The code is stored on deals, the label is what people read. */
export type LeadSource = {
  code: DealSource;
  label: string;
  is_active: boolean;
  position: number;
} & Pick<RaRecord, "id">;

/** A partner link (short public form) or the website connection that sends leads in. */
export type LeadPartner = {
  office_id: Identifier;
  name: string;
  kind: "partner" | "website";
  source: DealSource;
  /** The code in the link of the form; it identifies the partner */
  code: string;
  is_active: boolean;
  created_at: string;
} & Pick<RaRecord, "id">;

export type StaffRole =
  | "owner"
  | "office_head"
  | "manager"
  | "designer"
  | "designer_sender"
  | "shop_typography"
  | "shop_wide_format"
  | "shop_signs"
  | "installer";

export type StaffRoleRecord = {
  sales_id: Identifier;
  role: StaffRole;
} & Pick<RaRecord, "id">;

export type DealStageHistory = {
  deal_id: Identifier;
  event:
    | "created"
    | "claimed"
    | "stage"
    | "assigned"
    | "released"
    | "call"
    | "source"
    | "handoff"
    | "payment_due"
    | "material"
    | "part"
    | "install_info"
    | "install_status"
    | "install_urgent"
    | "delivery"
    | "handover"
    | "partial_departure";
  from_stage: string | null;
  to_stage: string | null;
  from_sales_id: Identifier | null;
  to_sales_id: Identifier | null;
  changed_by: Identifier | null;
  reason: string | null;
  created_at: string;
} & Pick<RaRecord, "id">;

/** One step of a workshop task: sent (created) or moved between in-progress and ready. */
export type OrderStageHistory = {
  order_id: Identifier;
  event: "created" | "stage";
  from_stage: ProductionStage | null;
  to_stage: ProductionStage | null;
  changed_by: Identifier | null;
  created_at: string;
} & Pick<RaRecord, "id">;

/** Answer of the deal commands (claim, transition, assign, create). */
export type DealCommandResult = {
  order_id?: Identifier;
  order_stage?: ProductionStage;
  deal_id: Identifier;
  version: number;
  stage: string;
  sales_id: Identifier | null;
  index?: number;
  task_id?: Identifier | null;
  contact_id?: Identifier;
  replayed: boolean;
};

export type ManualDealData = {
  name: string;
  contact_id?: Identifier;
  new_contact?: {
    first_name?: string;
    last_name?: string;
    phone?: string;
    email?: string;
  };
  company_id?: Identifier | null;
  description?: string;
  source: DealSource;
  received_at?: string;
  categories?: string[];
  amount?: number | null;
  assign_to_me?: boolean;
  /** Needed from somebody who works for every office; a person of one office always creates for the own */
  office_id?: Identifier | null;
};

export type DealNote = {
  deal_id: Identifier;
  text: string;
  date: string;
  sales_id: Identifier;
  attachments?: AttachmentNote[];

  // This is defined for compatibility with `ContactNote`
  status?: undefined;
} & Pick<RaRecord, "id">;

export type Tag = {
  id: number;
  name: string;
  color: string;
};

export type Task = {
  contact_id: Identifier;
  type: string;
  text: string;
  due_date: string;
  done_date?: string | null;
  sales_id?: Identifier;
  created_at?: string;
  deal_id?: Identifier | null;
} & Pick<RaRecord, "id">;

export type ActivityCompanyCreated = {
  type: typeof COMPANY_CREATED;
  company_id: Identifier;
  company: Company;
  sales_id: Identifier;
  date: string;
} & Pick<RaRecord, "id">;

export type ActivityContactCreated = {
  type: typeof CONTACT_CREATED;
  company_id: Identifier;
  sales_id?: Identifier;
  contact: Contact;
  date: string;
} & Pick<RaRecord, "id">;

export type ActivityContactNoteCreated = {
  type: typeof CONTACT_NOTE_CREATED;
  sales_id?: Identifier;
  contactNote: ContactNote;
  date: string;
} & Pick<RaRecord, "id">;

export type ActivityDealCreated = {
  type: typeof DEAL_CREATED;
  company_id: Identifier;
  sales_id?: Identifier | null;
  deal: Deal;
  date: string;
};

export type ActivityDealNoteCreated = {
  type: typeof DEAL_NOTE_CREATED;
  sales_id?: Identifier;
  dealNote: DealNote;
  date: string;
};

export type Activity = RaRecord &
  (
    | ActivityCompanyCreated
    | ActivityContactCreated
    | ActivityContactNoteCreated
    | ActivityDealCreated
    | ActivityDealNoteCreated
  );

export interface RAFile {
  src: string;
  title: string;
  path?: string;
  rawFile: File;
  type?: string;
}

export type AttachmentNote = RAFile;

export interface LabeledValue {
  value: string;
  label: string;
}

export type DealStage = LabeledValue;

export interface NoteStatus extends LabeledValue {
  color: string;
}

export interface ContactGender {
  value: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
}

export type SearchResourceName =
  "companies" | "contacts" | "deals" | "tasks" | "contact_notes" | "deal_notes";

export type SearchResult = {
  resource: SearchResourceName;
  record_id: Identifier;
  title: string | null;
  subtitle: string | null;
  contact_id: Identifier | null;
  deal_id: Identifier | null;
  date: string | null;
  /** The searched fields, to show and highlight where the query matched. */
  content: string | null;
};

export type DealPayment = {
  deal_id: Identifier;
  kind: "payment" | "refund";
  amount: number;
  paid_at: string;
  comment: string | null;
  currency: string;
  created_by: Identifier | null;
  created_at: string;
} & Pick<RaRecord, "id">;

/** A row of the analytics table: the money of one deal. */
export type DealFinanceRow = {
  name: string;
  stage: string;
  sales_id: Identifier | null;
  customer_name: string;
  expected_closing_date: string | null;
  amount: number | null;
  paid: number;
  // null while the amount of the deal is unknown, negative for an overpayment
  balance: number | null;
  // The tasks of the workshops of the deal: the deal counts once however many tasks it has
  orders_total: number | null;
  orders_ready: number | null;
  order_stage: ProductionStage | null;
  order_due_date: string | null;
} & Pick<RaRecord, "id">;

export type FinanceSummary = {
  total_count: number;
  in_work_count: number;
  in_work_amount: number;
  in_work_without_amount: number;
  paid: number;
  remaining: number;
  overpaid: number;
};

/** The numbers of one stage over the board: the open deals and their amount. */
export type StageSummaryRow = {
  stage: string;
  count: number;
  amount: number;
};
