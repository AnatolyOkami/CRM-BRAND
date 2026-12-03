import {
  useDataProvider,
  useGetIdentity,
  useGetOne,
  useNotify,
  useTranslate,
} from "ra-core";
import { useQueryClient } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

import { Link } from "react-router";

import type { CrmDataProvider } from "../providers/types";
import { shopRole, staffName, staffWithRoles } from "../sales/staff";
import { useStaffDirectory } from "../sales/useStaffDirectory";
import type { ProductionOrder } from "../types";
import { canMoveShopTask, getShop } from "../workshops/shops";
import { OrderMaterials } from "./OrderMaterials";
import { OrderNotes } from "./OrderNotes";

/** Everything the workshop needs to make the order: instructions, due date, files and links. */
export const OrderDialog = ({
  order: opened,
  canOpenDeal = false,
  onClose,
}: {
  order: ProductionOrder | null;
  /** The sales people open the deal of the task; a workshop employee has no access to it */
  canOpenDeal?: boolean;
  onClose: () => void;
}) => {
  const translate = useTranslate();
  const notify = useNotify();
  const queryClient = useQueryClient();
  const dataProvider = useDataProvider<CrmDataProvider>();
  const { identity } = useGetIdentity();
  // The board hands over a snapshot: the task is read again, so that the assignee and the counters are fresh
  const { data: fresh } = useGetOne<ProductionOrder>(
    "production_orders",
    { id: opened?.id },
    { enabled: opened != null },
  );
  const order = fresh ?? opened;
  const canWrite =
    order != null && canMoveShopTask(identity?.roles, order.shop);
  const { data: staff = [] } = useStaffDirectory(order != null);
  const assignee = staff.find((person) => person.id === order?.assignee_id);
  const workshopStaff = order
    ? staffWithRoles(staff, [shopRole(order.shop)])
    : [];

  const assign = async (value: string) => {
    if (!order) return;
    try {
      await dataProvider.setOrderAssignee(
        order.id,
        value ? Number(value) : null,
      );
      notify("crm.order_notes.assignee_saved", { type: "success" });
    } catch {
      notify("crm.board.error_generic", { type: "error" });
    }
    await queryClient.invalidateQueries({ queryKey: ["production_orders"] });
  };

  return (
    <Dialog open={order != null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto lg:max-w-2xl">
        {order && (
          <>
            <DialogHeader>
              <DialogTitle>
                {translate("crm.order.number", { number: order.deal_id })} ·{" "}
                {order.product_name}
              </DialogTitle>
            </DialogHeader>
            <div className="flex flex-col gap-3">
              <div className="grid gap-3 sm:grid-cols-3">
                <Fact
                  label={translate("crm.workshops.shop")}
                  value={translate(getShop(order.shop).labelKey)}
                />
                <Fact
                  label={translate("crm.production.customer")}
                  value={order.customer_name || "—"}
                />
                <Fact
                  label={translate("crm.order.status")}
                  value={translate(`crm.order.stages.${order.stage}`)}
                />
                <Fact
                  label={translate("crm.order.due_date")}
                  value={order.due_date ?? translate("crm.order.no_due_date")}
                />
              </div>
              <label className="flex flex-col">
                <span className="text-xs tracking-wide text-muted-foreground">
                  {translate("crm.order_notes.assignee")}
                </span>
                {canWrite ? (
                  <select
                    aria-label={translate("crm.order_notes.assignee")}
                    value={
                      order.assignee_id == null ? "" : String(order.assignee_id)
                    }
                    onChange={(event) => void assign(event.target.value)}
                    className="h-9 w-full rounded-md border bg-background px-2 text-sm sm:max-w-xs"
                  >
                    <option value="">
                      {translate("crm.order_notes.nobody")}
                    </option>
                    {workshopStaff.map((person) => (
                      <option key={person.id} value={String(person.id)}>
                        {staffName(person)}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="text-sm">
                    {assignee ? staffName(assignee) : "—"}
                  </span>
                )}
              </label>
              {order.one_c_number && (
                <Fact
                  label={translate("crm.send_dialog.one_c_number")}
                  value={order.one_c_number}
                />
              )}
              {order.instructions && (
                <div className="whitespace-pre-line text-sm">
                  <span className="text-xs text-muted-foreground">
                    {translate("crm.order.instructions")}
                  </span>
                  <p>{order.instructions}</p>
                </div>
              )}
              <OrderMaterials orderId={order.id} />
              <OrderNotes order={order} canWrite={canWrite} />
              {canOpenDeal && (
                <Link
                  to={`/deals/${order.deal_id}/show`}
                  className="text-sm text-primary underline-offset-4 hover:underline"
                  onClick={onClose}
                >
                  {translate("crm.workshops.open_deal")}
                </Link>
              )}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
};

const Fact = ({ label, value }: { label: string; value: string }) => (
  <div className="flex flex-col">
    <span className="text-xs tracking-wide text-muted-foreground">{label}</span>
    <span className="text-sm">{value}</span>
  </div>
);
