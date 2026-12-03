import type { InstallJob, InstallStatus, ProductionShop } from "../types";

export const INSTALL_STATUSES: InstallStatus[] = ["to-plan", "planned", "done"];

/** The droppable ids of the installation columns, e.g. "install-planned". */
export const installDroppableId = (status: InstallStatus) =>
  `install-${status}`;

export const parseInstallDroppableId = (id: string): InstallStatus | null => {
  const status = id.startsWith("install-") ? id.slice("install-".length) : "";
  return (INSTALL_STATUSES as string[]).includes(status)
    ? (status as InstallStatus)
    : null;
};

/** How many workshop tasks of the job are ready, and of how many. */
export const readiness = (job: Pick<InstallJob, "orders">) => ({
  ready: job.orders.filter((order) => order.stage === "ready").length,
  total: job.orders.length,
});

/** A job can be taken when at least one task of a workshop is ready (the installer may leave for a part). */
export const canTakeJob = (job: Pick<InstallJob, "orders">) =>
  readiness(job).ready > 0;

export const jobsOf = (jobs: InstallJob[], status: InstallStatus) =>
  jobs.filter((job) => job.install_status === status);

/** The workshops with a ready task, in the order of the workshops. */
export const readyShops = (job: Pick<InstallJob, "orders">): ProductionShop[] =>
  (["typography", "wide-format", "signs"] as ProductionShop[]).filter((shop) =>
    job.orders.some((order) => order.shop === shop && order.stage === "ready"),
  );
