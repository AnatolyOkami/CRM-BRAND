import { describe, expect, it } from "vitest";

import {
  getDesignSteps,
  getMoveTargets,
  isDesignStage,
  dealNeedsInstall,
  missingInstallFields,
  summarizeParts,
} from "./designFlow";

const designer = { canSell: false, canDesign: true };
const manager = { canSell: true, canDesign: false };

describe("getDesignSteps", () => {
  it("leads the designer through the stages: take, layout ready, approval, approved", () => {
    expect(getDesignSteps("design-task", designer).map((s) => s.to)).toEqual([
      "design-in-progress",
    ]);
    expect(
      getDesignSteps("design-in-progress", designer).map((s) => s.to),
    ).toEqual(["design-ready"]);
    expect(getDesignSteps("design-ready", designer).map((s) => s.to)).toEqual([
      "approval",
      "design-in-progress",
    ]);
    expect(getDesignSteps("approval", designer).map((s) => s.to)).toEqual([
      "approved",
      "design-in-progress",
    ]);
  });

  it("makes the usual next step the main button", () => {
    const steps = getDesignSteps("design-ready", designer);

    expect(steps.filter((step) => step.main).map((s) => s.to)).toEqual([
      "approval",
    ]);
  });

  it("lets only the sales people put the task for the designer", () => {
    expect(getDesignSteps("order", manager).map((s) => s.to)).toEqual([
      "design-task",
    ]);
    expect(getDesignSteps("order", designer)).toEqual([]);
  });

  it("gives nobody a button outside the design", () => {
    expect(getDesignSteps("processing", manager)).toEqual([]);
    expect(getDesignSteps("won", manager)).toEqual([]);
    expect(
      getDesignSteps("design-task", { canSell: false, canDesign: false }),
    ).toEqual([]);
  });
});

describe("isDesignStage", () => {
  it("knows the five design stages", () => {
    expect(isDesignStage("approval")).toBe(true);
    expect(isDesignStage("order")).toBe(false);
  });
});

describe("summarizeParts", () => {
  it("counts the approved parts", () => {
    expect(
      summarizeParts([
        { approved: true },
        { approved: false },
        { approved: true },
      ]),
    ).toEqual({ total: 3, approved: 2 });
    expect(summarizeParts([])).toEqual({ total: 0, approved: 0 });
  });
});

describe("missingInstallFields", () => {
  it("lists the empty fields of the installation data, blank ones included", () => {
    expect(
      missingInstallFields({
        install_address: "ул. Ленина, 5",
        install_date: "  ",
        install_contact_name: null,
      }),
    ).toEqual([
      "install_date",
      "install_contact_name",
      "install_contact_phone",
    ]);
    expect(
      missingInstallFields({
        install_address: "a",
        install_date: "2026-12-10",
        install_contact_name: "c",
        install_contact_phone: "d",
      }),
    ).toEqual([]);
  });
});

describe("getMoveTargets", () => {
  it("lets the sales people choose any work stage but the current one", () => {
    const targets = getMoveTargets("order", {
      canSell: true,
      canDesign: false,
    });

    expect(targets).toContain("processing");
    expect(targets).toContain("approved");
    expect(targets).not.toContain("order");
    expect(targets).not.toContain("won");
    expect(targets).not.toContain("lost");
  });

  it("limits a designer to the design stages", () => {
    const targets = getMoveTargets("design-ready", {
      canSell: false,
      canDesign: true,
    });

    expect(targets).toEqual([
      "design-task",
      "design-in-progress",
      "approval",
      "approved",
    ]);
    expect(
      getMoveTargets("order", { canSell: false, canDesign: true }),
    ).toEqual([]);
  });

  it("offers nothing for a finished or an unworked deal", () => {
    for (const stage of ["won", "lost", "opportunity"]) {
      expect(
        getMoveTargets(stage, { canSell: true, canDesign: false }),
      ).toEqual([]);
    }
  });
});

describe("dealNeedsInstall", () => {
  it("skips the installation for a deal that is only polygraphy", () => {
    expect(dealNeedsInstall({ categories: ["polygraphy"] })).toBe(false);
  });

  it("keeps the installation when any product is mounted or the products are not known", () => {
    expect(dealNeedsInstall({ categories: ["polygraphy", "signs"] })).toBe(
      true,
    );
    expect(dealNeedsInstall({ categories: [] })).toBe(true);
    expect(dealNeedsInstall({})).toBe(true);
  });
});
