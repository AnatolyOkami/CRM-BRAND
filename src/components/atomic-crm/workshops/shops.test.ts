import { describe, expect, it } from "vitest";

import {
  canMoveShopTask,
  canSendToWorkshop,
  getPaymentNeed,
  getShop,
  validateSendForm,
} from "./shops";

const base = {
  productName: "Баннер",
  fileCount: 1,
  oneCNumber: "",
  paymentDueAt: "2026-12-05T10:00",
};
const paid = { needed: false, existingDueAt: null };

describe("validateSendForm", () => {
  it("needs the product in every workshop", () => {
    for (const id of ["typography", "wide-format", "signs"] as const) {
      expect(
        validateSendForm(getShop(id), { ...base, productName: " " }, paid),
      ).toEqual({ productName: "ra.validation.required" });
    }
  });

  it("takes a typography task without a file but not wide format printing or signs", () => {
    const noFile = { ...base, fileCount: 0 };

    expect(validateSendForm(getShop("typography"), noFile, paid)).toEqual({});
    expect(validateSendForm(getShop("wide-format"), noFile, paid)).toEqual({
      files: "crm.send_dialog.file_required",
    });
    expect(validateSendForm(getShop("signs"), noFile, paid)).toEqual({
      files: "crm.send_dialog.file_required",
    });
  });

  it("limits the number of the accounting system to forty characters, in the typography", () => {
    const long = { ...base, oneCNumber: "x".repeat(41) };

    expect(validateSendForm(getShop("typography"), long, paid)).toEqual({
      oneCNumber: "crm.send_dialog.one_c_too_long",
    });
    expect(validateSendForm(getShop("signs"), long, paid)).toEqual({});
  });

  it("asks for the moment of the payment task of an unpaid deal, unless the task is already there", () => {
    const unpaid = { needed: true, existingDueAt: null };
    const reused = { needed: true, existingDueAt: "2026-12-05T10:00:00Z" };
    const empty = { ...base, paymentDueAt: "" };

    expect(validateSendForm(getShop("typography"), empty, unpaid)).toEqual({
      paymentDueAt: "crm.send_dialog.payment_due_required",
    });
    expect(validateSendForm(getShop("typography"), empty, reused)).toEqual({});
    expect(validateSendForm(getShop("typography"), base, unpaid)).toEqual({});
  });
});

describe("getPaymentNeed", () => {
  it("is needed while the deal is not paid in full, and for an unknown price", () => {
    expect(getPaymentNeed({ amount: 1000 }, 400, null).needed).toBe(true);
    expect(getPaymentNeed({ amount: 1000 }, 1000, null).needed).toBe(false);
    expect(getPaymentNeed({ amount: 1000 }, 1500, null).needed).toBe(false);
    expect(getPaymentNeed({ amount: null }, 5000, null).needed).toBe(true);
  });
});

describe("canMoveShopTask", () => {
  it("lets a workshop employee move the tasks of the own workshop only, and the owner every one", () => {
    expect(canMoveShopTask(["shop_signs"], "signs")).toBe(true);
    expect(canMoveShopTask(["shop_signs"], "typography")).toBe(false);
    expect(canMoveShopTask(["owner"], "wide-format")).toBe(true);
    expect(canMoveShopTask(["manager"], "signs")).toBe(false);
    expect(canMoveShopTask(undefined, "signs")).toBe(false);
  });
});

describe("canSendToWorkshop", () => {
  it("is open from the order stage on and closed before and after", () => {
    for (const stage of ["order", "design-ready", "approval", "approved"]) {
      expect(canSendToWorkshop(stage)).toBe(true);
    }
    for (const stage of ["opportunity", "processing", "lost", "won"]) {
      expect(canSendToWorkshop(stage)).toBe(false);
    }
  });
});
