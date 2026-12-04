import type { NotificationEvent } from "../types";

type Translate = (key: string, options?: Record<string, unknown>) => string;

/** The sentence of a personal notification: the layout is ready, the installation is done or a workshop task is ready. */
export const describeNotification = (
  translate: Translate,
  notification: NotificationEvent,
): string => {
  const { payload } = notification;
  if (notification.kind === "design_ready") {
    return translate("crm.notifications.design_ready", {
      number: payload.order_number,
      name: payload.deal_name ?? "",
    });
  }
  if (notification.kind === "install_done") {
    return translate("crm.notifications.install_done", {
      number: payload.order_number,
      name: payload.deal_name ?? "",
    });
  }
  return translate(
    payload.shop
      ? "crm.notifications.order_ready_shop"
      : "crm.notifications.order_ready",
    {
      number: payload.order_number,
      customer: payload.customer_name || "—",
      shop: payload.shop
        ? translate(`crm.shops.${payload.shop.replace("-", "_")}`)
        : "",
    },
  );
};
