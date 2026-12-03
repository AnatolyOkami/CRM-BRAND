import { describe, expect, it } from "vitest";

import { getPaymentStatus } from "./paymentStatus";

describe("getPaymentStatus", () => {
  it("is unknown while the price is not set, whatever was paid", () => {
    expect(getPaymentStatus(null, 0)).toBe("unknown");
    expect(getPaymentStatus(undefined, 5000)).toBe("unknown");
  });

  it("tells not paid, partly paid and paid in full apart", () => {
    expect(getPaymentStatus(10000, 0)).toBe("unpaid");
    expect(getPaymentStatus(10000, 3000)).toBe("partial");
    expect(getPaymentStatus(10000, 10000)).toBe("paid");
  });

  it("shows an overpayment apart", () => {
    expect(getPaymentStatus(10000, 12000)).toBe("overpaid");
  });

  it("counts refunds: the sum of the payments minus the refunds decides", () => {
    // 10 000 paid, 4 000 refunded: the caller passes the net sum
    expect(getPaymentStatus(10000, 6000)).toBe("partial");
    expect(getPaymentStatus(10000, -1000)).toBe("unpaid");
  });
});
