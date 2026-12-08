import { describe, expect, it } from "vitest";

import type { InstallJob } from "../types";
import {
  canConfirmPartial,
  canFinishJob,
  canTakeJob,
  formatPlanned,
  plannedAtFrom,
  splitPlanned,
  remainingOrders,
  installDroppableId,
  jobsOf,
  parseInstallDroppableId,
  readiness,
  readyShops,
} from "./installJobs";

const job = (
  status: InstallJob["install_status"],
  stages: ("in-progress" | "ready")[],
): InstallJob => ({
  deal_id: 1,
  office_id: 1,
  name: "Баннер",
  install_status: status,
  install_address: null,
  install_when: null,
  install_date: null,
  install_time: null,
  install_contact_name: null,
  install_contact_phone: null,
  installer_id: null,
  installer_name: null,
  planned_at: null,
  urgent: false,
  urgent_at: null,
  urgent_by: null,
  departures: [],
  orders: stages.map((stage, index) => ({
    id: index + 1,
    shop: (["typography", "wide-format", "signs"] as const)[index % 3],
    stage,
    product_name: "x",
  })),
  notes: [],
});

describe("installation jobs", () => {
  it("turns a column id into a status and back", () => {
    expect(parseInstallDroppableId(installDroppableId("planned"))).toBe(
      "planned",
    );
    expect(parseInstallDroppableId("typography-done")).toBeNull();
    expect(parseInstallDroppableId("install-unknown")).toBeNull();
  });

  it("counts the ready tasks and lets the installer take a job with something ready", () => {
    expect(readiness(job("to-plan", ["ready", "in-progress"]))).toEqual({
      ready: 1,
      total: 2,
    });
    expect(canTakeJob(job("to-plan", ["ready", "in-progress"]))).toBe(true);
    expect(canTakeJob(job("to-plan", ["in-progress"]))).toBe(false);
  });

  it("names the workshops whose tasks are ready", () => {
    expect(readyShops(job("to-plan", ["in-progress", "ready"]))).toEqual([
      "wide-format",
    ]);
  });

  it("groups the jobs by status", () => {
    const jobs = [job("to-plan", []), job("done", []), job("to-plan", [])];

    expect(jobsOf(jobs, "to-plan")).toHaveLength(2);
    expect(jobsOf(jobs, "planned")).toHaveLength(0);
  });
});

describe("the finish and the partial departure", () => {
  it("finishes the job only when every item of the kit is ready", () => {
    expect(canFinishJob(job("planned", ["ready", "ready"]))).toBe(true);
    expect(canFinishJob(job("planned", ["ready", "in-progress"]))).toBe(false);
    expect(canFinishJob(job("planned", []))).toBe(false);
  });

  it("allows a partial departure of a planned job with ready items and a remainder", () => {
    expect(canConfirmPartial(job("planned", ["ready", "in-progress"]))).toBe(
      true,
    );
    expect(canConfirmPartial(job("planned", ["ready", "ready"]))).toBe(false);
    expect(canConfirmPartial(job("planned", ["in-progress"]))).toBe(false);
    expect(canConfirmPartial(job("to-plan", ["ready", "in-progress"]))).toBe(
      false,
    );
    expect(
      remainingOrders(job("planned", ["ready", "in-progress"])).map(
        (order) => order.id,
      ),
    ).toEqual([2]);
  });
});

describe("the planned date", () => {
  it("keeps the date and the time of the form through the server and back", () => {
    const iso = plannedAtFrom("2027-01-20", "10:30");

    expect(splitPlanned(iso)).toEqual({ date: "2027-01-20", time: "10:30" });
    expect(formatPlanned(iso!)).toBe("20.01.2027 10:30");
  });

  it("plans a date without a time and shows only the date", () => {
    const iso = plannedAtFrom("2027-01-20", "");

    expect(splitPlanned(iso)).toEqual({ date: "2027-01-20", time: "" });
    expect(formatPlanned(iso!)).toBe("20.01.2027");
  });

  it("refuses a broken date", () => {
    expect(plannedAtFrom("", "10:00")).toBeNull();
    expect(plannedAtFrom("20.01.2027", "")).toBeNull();
  });
});
