import { useGetList, useTranslate } from "ra-core";

import { AddTask } from "../tasks/AddTask";
import { Task } from "../tasks/Task";
import type { Deal, Task as TaskRecord } from "../types";

/**
 * The tasks of the deal: the automatic ones (the first call comes due a day after the deal is taken) and the ones the
 * manager adds by hand from here. A task needs a client, so a deal without a contact cannot get one.
 */
export const DealTasks = ({ deal }: { deal: Deal }) => {
  const translate = useTranslate();
  const { data: tasks = [] } = useGetList<TaskRecord>("tasks", {
    filter: { deal_id: deal.id },
    pagination: { page: 1, perPage: 100 },
    sort: { field: "due_date", order: "ASC" },
  });
  const contactId = deal.contact_ids?.[0];

  return (
    <section
      aria-label={translate("crm.deal_tasks.title")}
      className="flex flex-col gap-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">
          {translate("crm.deal_tasks.title")}
        </h3>
        {contactId != null && !deal.archived_at && (
          <AddTask display="button" contactId={contactId} dealId={deal.id} />
        )}
      </div>
      {tasks.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {translate(
            contactId == null
              ? "crm.deal_tasks.no_contact"
              : "crm.deal_tasks.empty",
          )}
        </p>
      ) : (
        <div className="space-y-2">
          {tasks.map((task) => (
            <Task key={task.id} task={task} />
          ))}
        </div>
      )}
    </section>
  );
};
