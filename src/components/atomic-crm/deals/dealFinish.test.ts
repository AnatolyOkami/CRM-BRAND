import { describe, expect, it } from "vitest";

import { canFinishDeal, getFinishChecks } from "./dealFinish";

const ready = { stage: "ready" as const, delivery: "install" as const };
const paid = { amount: 1000, balance: 0 };

describe("getFinishChecks", () => {
  it("finishes a mounted and paid order only after the installation", () => {
    const orders = [{ ...ready, handed_over_at: null }];

    expect(
      canFinishDeal(
        getFinishChecks({ install_status: "planned" }, orders, paid),
      ),
    ).toBe(false);
    expect(
      canFinishDeal(getFinishChecks({ install_status: "done" }, orders, paid)),
    ).toBe(true);
  });

  it("needs a known amount and the full payment", () => {
    const orders = [
      {
        stage: "ready" as const,
        delivery: "pickup" as const,
        handed_over_at: "2027-01-01",
      },
    ];
    const deal = { install_status: null };

    expect(
      canFinishDeal(
        getFinishChecks(deal, orders, { amount: null, balance: null }),
      ),
    ).toBe(false);
    expect(
      canFinishDeal(
        getFinishChecks(deal, orders, { amount: 1000, balance: 400 }),
      ),
    ).toBe(false);
    expect(canFinishDeal(getFinishChecks(deal, orders, paid))).toBe(true);
  });

  it("waits for the handover of a pickup task and for every workshop task", () => {
    const deal = { install_status: null };
    const notHanded = [
      {
        stage: "ready" as const,
        delivery: "pickup" as const,
        handed_over_at: null,
      },
    ];
    const notReady = [
      {
        stage: "in-progress" as const,
        delivery: "pickup" as const,
        handed_over_at: null,
      },
    ];

    expect(canFinishDeal(getFinishChecks(deal, notHanded, paid))).toBe(false);
    expect(canFinishDeal(getFinishChecks(deal, notReady, paid))).toBe(false);
    expect(canFinishDeal(getFinishChecks(deal, [], paid))).toBe(false);
  });

  it("does not ask for an installation when nothing is mounted", () => {
    const checks = getFinishChecks(
      { install_status: null },
      [{ stage: "ready", delivery: "pickup", handed_over_at: "2027-01-01" }],
      paid,
    );

    expect(checks.find((check) => check.id === "installed")?.applies).toBe(
      false,
    );
  });
});
