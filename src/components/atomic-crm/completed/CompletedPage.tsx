import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Paperclip,
} from "lucide-react";
import {
  useGetIdentity,
  useGetList,
  useLocaleState,
  useTranslate,
} from "ra-core";
import { useMemo, useState } from "react";
import { Link } from "react-router";

import { HistoryEntry } from "../deals/DealHistory";
import { hasSalesRole } from "../providers/commons/canAccess";
import { useGetSalesName } from "../sales/useGetSalesName";
import type {
  Deal,
  DealStageHistory,
  OrderNote,
  OrderStageHistory,
  ProductionOrder,
} from "../types";
import { getShop } from "../workshops/shops";
import { buildChronicle, formatMoment, type ChronicleItem } from "./chronicle";

const PAGE_SIZE = 50;

/**
 * The finished orders: the deals whose installation is done (the installer pressed "Done") or that the manager closed
 * as won. Each one opens into the full story: what was produced, what was mounted, every date and every comment.
 */
export const CompletedPage = () => {
  const translate = useTranslate();
  const { identity, isPending: identityPending } = useGetIdentity();
  const allowed = hasSalesRole(identity?.roles);

  const { data: deals = [], isPending } = useGetList<Deal>(
    "deals",
    {
      filter: { "@or": { "install_status@eq": "done", "stage@eq": "won" } },
      sort: { field: "updated_at", order: "DESC" },
      pagination: { page: 1, perPage: PAGE_SIZE },
    },
    { enabled: allowed },
  );
  const dealIds = useMemo(() => deals.map((deal) => deal.id), [deals]);
  const { data: orders = [] } = useGetList<ProductionOrder>(
    "production_orders",
    {
      filter: { "deal_id@in": `(${dealIds.join(",")})` },
      sort: { field: "created_at", order: "ASC" },
      pagination: { page: 1, perPage: 500 },
    },
    { enabled: allowed && dealIds.length > 0 },
  );

  if (identityPending) return null;
  if (!allowed) {
    return (
      <p className="mt-8 text-center text-muted-foreground">
        {translate("ra.message.not_authorized", { _: "Access denied" })}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-semibold">
          {translate("crm.completed.title")}
        </h1>
        <p className="text-sm text-muted-foreground">
          {translate("crm.completed.hint")}
        </p>
      </div>
      {!isPending && deals.length === 0 && (
        <p className="text-muted-foreground">
          {translate("crm.completed.empty")}
        </p>
      )}
      <ul className="flex flex-col gap-3">
        {deals.map((deal) => (
          <CompletedDeal
            key={deal.id}
            deal={deal}
            orders={orders.filter((order) => order.deal_id === deal.id)}
          />
        ))}
      </ul>
    </div>
  );
};

const CompletedDeal = ({
  deal,
  orders,
}: {
  deal: Deal;
  orders: ProductionOrder[];
}) => {
  const translate = useTranslate();
  const [locale = "ru"] = useLocaleState();
  const [open, setOpen] = useState(false);
  const Chevron = open ? ChevronDown : ChevronRight;
  const finished = deal.install_status === "done" && deal.stage !== "won";
  const customer = orders.find((order) => order.customer_name)?.customer_name;

  return (
    <li className="rounded-lg border bg-card p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="truncate text-base font-semibold">{deal.name}</h2>
          {customer && (
            <p className="text-sm text-muted-foreground">{customer}</p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
            {translate(
              finished ? "crm.completed.mounted" : "crm.completed.closed",
            )}
          </span>
          <span className="text-xs text-muted-foreground">
            {formatMoment(deal.updated_at, locale)}
          </span>
          <Link
            to={`/deals/${deal.id}/show`}
            className="flex items-center gap-1 text-xs underline"
          >
            {translate("crm.completed.open_deal")}
            <ExternalLink className="h-3 w-3" />
          </Link>
        </div>
      </div>

      {orders.length > 0 && (
        <ul className="mt-2 flex flex-col gap-1 text-sm">
          {orders.map((order) => (
            <li key={order.id}>
              <span className="font-medium">
                {translate(getShop(order.shop).labelKey)}
              </span>
              : {order.product_name}
              <span className="ml-2 text-xs text-muted-foreground">
                {order.ready_at
                  ? `${translate("crm.completed.ready")} ${formatMoment(order.ready_at, locale)}`
                  : ""}
              </span>
            </li>
          ))}
        </ul>
      )}

      <button
        type="button"
        aria-expanded={open}
        className="mt-3 flex items-center gap-1 text-sm font-semibold text-muted-foreground hover:text-foreground"
        onClick={() => setOpen((current) => !current)}
      >
        <Chevron className="h-4 w-4" />
        {translate("crm.completed.chronicle")}
      </button>
      {open && <Chronicle dealId={deal.id} orders={orders} />}
    </li>
  );
};

const Chronicle = ({
  dealId,
  orders,
}: {
  dealId: Deal["id"];
  orders: ProductionOrder[];
}) => {
  const translate = useTranslate();
  const orderIds = orders.map((order) => order.id);
  const orderFilter = { "order_id@in": `(${orderIds.join(",")})` };
  const hasOrders = orderIds.length > 0;
  const page = { page: 1, perPage: 500 };

  const { data: history = [] } = useGetList<DealStageHistory>(
    "deal_stage_history",
    {
      filter: { deal_id: dealId },
      sort: { field: "id", order: "ASC" },
      pagination: page,
    },
  );
  const { data: orderHistory = [] } = useGetList<OrderStageHistory>(
    "order_stage_history",
    {
      filter: orderFilter,
      sort: { field: "id", order: "ASC" },
      pagination: page,
    },
    { enabled: hasOrders },
  );
  const { data: notes = [] } = useGetList<OrderNote>(
    "production_order_notes",
    {
      filter: orderFilter,
      sort: { field: "id", order: "ASC" },
      pagination: page,
    },
    { enabled: hasOrders },
  );

  const items = useMemo(
    () => buildChronicle({ history, orders, orderHistory, notes }),
    [history, orders, orderHistory, notes],
  );

  return (
    <ol
      aria-label={translate("crm.completed.chronicle")}
      className="mt-2 flex flex-col gap-2 border-l pl-3"
    >
      {items.map((item) => (
        <ChronicleRow key={item.key} item={item} />
      ))}
    </ol>
  );
};

const ChronicleRow = ({ item }: { item: ChronicleItem }) => {
  const translate = useTranslate();
  const [locale = "ru"] = useLocaleState();

  if (item.kind === "history") {
    return <HistoryEntry entry={item.entry} />;
  }
  if (item.kind === "order") {
    return (
      <OrderRow
        text={translate(`crm.completed.order_${item.event}`, {
          shop: translate(getShop(item.order.shop).labelKey),
          product: item.order.product_name,
        })}
        at={item.at}
        authorId={item.changedBy}
        locale={locale}
      />
    );
  }
  return <NoteRow note={item.note} locale={locale} />;
};

const OrderRow = ({
  text,
  at,
  authorId,
  locale,
}: {
  text: string;
  at: string;
  authorId: number | string | null;
  locale: string;
}) => {
  const translate = useTranslate();
  const author = useGetSalesName(authorId ?? undefined, {
    enabled: authorId != null,
  });
  return (
    <li className="text-sm">
      <span>{text}</span>
      <span className="ml-2 text-xs text-muted-foreground">
        {formatMoment(at, locale)}
        {author
          ? ` · ${translate("crm.deal_history.by", { name: author })}`
          : ""}
      </span>
    </li>
  );
};

const NoteRow = ({ note, locale }: { note: OrderNote; locale: string }) => {
  const translate = useTranslate();
  const author = useGetSalesName(note.author_id ?? undefined, {
    enabled: note.author_id != null,
  });
  return (
    <li className="rounded-md bg-muted/50 p-2 text-sm">
      <div className="text-xs text-muted-foreground">
        {author || translate("crm.completed.unknown_author")} ·{" "}
        {formatMoment(note.created_at, locale)}
        {note.for_installer && ` · ${translate("crm.completed.for_installer")}`}
      </div>
      {note.body && <p className="whitespace-pre-wrap">{note.body}</p>}
      {note.files?.length > 0 && (
        <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
          <Paperclip className="h-3 w-3" />
          {note.files.map((file) => file.name).join(", ")}
        </p>
      )}
    </li>
  );
};

CompletedPage.path = "/completed";
