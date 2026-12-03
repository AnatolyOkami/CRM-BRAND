import { useTranslate } from "ra-core";

import type { ProductionOrder } from "../types";
import { SHOPS } from "./shops";

/**
 * The compact progress of the workshops on the card of the deal: a pill for each workshop that has a
 * task, in the tone of the workshop, with the number of its ready tasks. The mark "sent to production" stays
 * on the card, the card itself does not move.
 */
export const WorkshopProgress = ({ tasks }: { tasks: ProductionOrder[] }) => {
  const translate = useTranslate();
  if (tasks.length === 0) return null;
  return (
    <ul
      className="flex flex-wrap gap-1"
      aria-label={translate("crm.workshops.title")}
    >
      {SHOPS.map((shop) => {
        const own = tasks.filter((task) => task.shop === shop.id);
        if (own.length === 0) return null;
        const ready = own.filter((task) => task.stage === "ready").length;
        return (
          <li
            key={shop.id}
            data-direction={shop.groupId}
            className="rounded-full border border-[var(--dir-border)] bg-[var(--dir-bg)] px-2 py-0.5 text-xs text-[var(--dir-ink)]"
          >
            {translate(shop.labelKey)} · {ready}/{own.length}
          </li>
        );
      })}
    </ul>
  );
};
