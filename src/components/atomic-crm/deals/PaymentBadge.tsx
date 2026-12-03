import { useTranslate } from "ra-core";
import { Badge } from "@/components/ui/badge";

import { PAYMENT_BADGE_CLASSES, getPaymentStatus } from "./paymentStatus";

/** The payment of a deal as a badge with a text: the tone alone never carries the meaning. */
export const PaymentBadge = ({
  amount,
  paid,
}: {
  amount: number | null | undefined;
  paid: number;
}) => {
  const translate = useTranslate();
  const status = getPaymentStatus(amount, paid);
  return (
    <Badge
      variant="outline"
      className={`w-fit ${PAYMENT_BADGE_CLASSES[status]}`}
      data-payment={status}
    >
      {translate(`crm.payment_status.${status}`)}
    </Badge>
  );
};
