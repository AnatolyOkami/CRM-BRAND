import { describe, expect, it } from "vitest";

import type { InstallJob } from "../types";
import {
  canTakeJob,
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
  name: "Баннер",
  install_status: status,
  install_address: null,
  install_when: null,
  install_contact_name: null,
  install_contact_phone: null,
  installer_id: null,
  installer_name: null,
  planned_at: null,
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
