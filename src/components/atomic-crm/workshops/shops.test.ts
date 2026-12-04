import { describe, expect, it } from "vitest";

import {
  canMoveShopTask,
  canSendToWorkshop,
  getShop,
  mergeMaterials,
  taskTone,
  validateSendForm,
} from "./shops";

const base = {
  productName: "Баннер",
  oneCNumber: "",
  installDate: "2026-12-20",
};

describe("validateSendForm", () => {
  it("needs the product in every workshop", () => {
    for (const id of ["typography", "wide-format", "signs"] as const) {
      expect(
        validateSendForm(getShop(id), { ...base, productName: " " }),
      ).toEqual({ productName: "ra.validation.required" });
    }
  });

  it("takes a task of every workshop without a file or a payment date", () => {
    for (const id of ["typography", "wide-format", "signs"] as const) {
      expect(validateSendForm(getShop(id), base)).toEqual({});
    }
  });

  it("asks an approximate installation date of the wide format and the signs, not of the typography", () => {
    const noDate = { ...base, installDate: "" };

    expect(validateSendForm(getShop("typography"), noDate)).toEqual({});
    for (const id of ["wide-format", "signs"] as const) {
      expect(validateSendForm(getShop(id), noDate)).toEqual({
        installDate: "crm.send_dialog.install_date_required",
      });
    }
  });

  it("limits the number of the accounting system to forty characters, in the typography", () => {
    const long = { ...base, oneCNumber: "x".repeat(41) };

    expect(validateSendForm(getShop("typography"), long)).toEqual({
      oneCNumber: "crm.send_dialog.one_c_too_long",
    });
    expect(validateSendForm(getShop("signs"), long)).toEqual({});
  });
});

describe("canMoveShopTask", () => {
  it("lets a workshop employee move the tasks of the own workshop, the sales people every one", () => {
    expect(canMoveShopTask(["shop_signs"], "signs")).toBe(true);
    expect(canMoveShopTask(["shop_signs"], "typography")).toBe(false);
    expect(canMoveShopTask(["owner"], "wide-format")).toBe(true);
    expect(canMoveShopTask(["manager"], "signs")).toBe(true);
    expect(canMoveShopTask(["designer"], "signs")).toBe(false);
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

describe("mergeMaterials", () => {
  const deal = (over: Record<string, unknown>) =>
    ({
      id: 1,
      deal_id: 5,
      kind: "file",
      label: null,
      url: null,
      file_path: null,
      file_name: null,
      file_size: null,
      mime_type: null,
      created_by: null,
      created_at: "",
      ...over,
    }) as never;

  it("sends what was ticked in the deal, then what was added in the form, once", () => {
    const merged = mergeMaterials(
      [
        deal({ file_path: "5/a.pdf", file_name: "a.pdf", file_size: 10 }),
        deal({ kind: "link", url: "https://x.example/m", label: "Макет" }),
      ],
      [
        { path: "5/a.pdf", name: "a.pdf", size: 10, type: "" },
        { path: "5/b.pdf", name: "b.pdf", size: 20, type: "" },
      ],
      [{ url: "https://x.example/m", label: "" }],
    );

    expect(merged.files.map((f) => f.path)).toEqual(["5/a.pdf", "5/b.pdf"]);
    expect(merged.links).toEqual([
      { url: "https://x.example/m", label: "Макет" },
    ]);
  });

  it("is empty when nothing was chosen or added", () => {
    expect(mergeMaterials([], [], [])).toEqual({ files: [], links: [] });
  });
});

describe("taskTone", () => {
  it("paints a waiting task red and a finished one green", () => {
    expect(taskTone("in-progress")).toContain("rose");
    expect(taskTone("ready")).toContain("emerald");
    expect(taskTone("ready")).not.toContain("rose");
  });
});
