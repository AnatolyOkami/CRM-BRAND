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

/** The ready items of the job. */
export const readyOrders = (job: Pick<InstallJob, "orders">) =>
  job.orders.filter((order) => order.stage === "ready");

/** The items that are not ready yet: they stay in the job after a partial departure. */
export const remainingOrders = (job: Pick<InstallJob, "orders">) =>
  job.orders.filter((order) => order.stage !== "ready");

/** The full installation can be finished only when every item of the kit is ready. */
export const canFinishJob = (job: Pick<InstallJob, "orders">) =>
  job.orders.length > 0 && remainingOrders(job).length === 0;

/** The manager may confirm a partial departure of a planned job that has ready items and a remainder. */
export const canConfirmPartial = (
  job: Pick<InstallJob, "orders" | "install_status">,
) =>
  job.install_status === "planned" &&
  readyOrders(job).length > 0 &&
  remainingOrders(job).length > 0;

const pad = (value: number) => String(value).padStart(2, "0");

/** A date and an optional time from the form, as the moment to send to the server (the time of the device). */
export const plannedAtFrom = (date: string, time: string): string | null => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const stamp = new Date(
    `${date}T${/^\d{2}:\d{2}$/.test(time) ? time : "00:00"}`,
  );
  return Number.isNaN(stamp.getTime()) ? null : stamp.toISOString();
};

/** The date and the time of a planned moment for the fields of the form; midnight means "no time". */
export const splitPlanned = (iso: string | null) => {
  if (!iso) return { date: "", time: "" };
  const stamp = new Date(iso);
  const date = `${stamp.getFullYear()}-${pad(stamp.getMonth() + 1)}-${pad(stamp.getDate())}`;
  const hasTime = stamp.getHours() !== 0 || stamp.getMinutes() !== 0;
  return {
    date,
    time: hasTime ? `${pad(stamp.getHours())}:${pad(stamp.getMinutes())}` : "",
  };
};

/** "20.01.2027 10:00", or only the date when no time was given. */
export const formatPlanned = (iso: string): string => {
  const { date, time } = splitPlanned(iso);
  const [year, month, day] = date.split("-");
  return `${day}.${month}.${year}${time ? ` ${time}` : ""}`;
};
