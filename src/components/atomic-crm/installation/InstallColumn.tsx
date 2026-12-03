import { Draggable, Droppable } from "@hello-pangea/dnd";
import { useTranslate } from "ra-core";

import type { InstallJob, InstallStatus } from "../types";
import { InstallJobCard } from "./InstallJobCard";
import { installDroppableId } from "./installJobs";

const TONE: Record<InstallStatus, string> = {
  "to-plan":
    "border-sky-300 border-l-sky-400 bg-sky-50 dark:border-sky-800 dark:bg-sky-950/30",
  planned:
    "border-amber-300 border-l-amber-400 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/30",
  done: "border-emerald-400 border-l-emerald-500 bg-emerald-50 dark:border-emerald-700 dark:bg-emerald-950/30",
};

/** One column of the installation: the jobs of a status; the cards can be dragged to the next column. */
export const InstallColumn = ({
  status,
  label,
  jobs,
  canAct,
  busy,
  onMove,
  className = "w-72 shrink-0",
}: {
  status: InstallStatus;
  label: string;
  jobs: InstallJob[];
  canAct: boolean;
  busy: boolean;
  onMove: (job: InstallJob, status: InstallStatus) => void;
  className?: string;
}) => {
  const translate = useTranslate();
  return (
    <div className={`flex flex-col pb-8 ${className}`}>
      <div className="flex flex-col items-center">
        <h3 className="text-base font-medium">
          {label}
          <span className="ml-2 text-sm font-normal text-muted-foreground">
            {jobs.length}
          </span>
        </h3>
        <p className="text-sm text-muted-foreground"> </p>
      </div>
      <Droppable droppableId={installDroppableId(status)}>
        {(provided, snapshot) => (
          <div
            ref={provided.innerRef}
            {...provided.droppableProps}
            className={`mt-2 flex min-h-24 flex-col gap-2 rounded-2xl ${
              snapshot.isDraggingOver ? "bg-background/60" : ""
            }`}
          >
            {jobs.length === 0 && !snapshot.isDraggingOver && (
              <p className="rounded-2xl border border-dashed p-3 text-center text-xs text-muted-foreground">
                {translate("crm.installation.empty")}
              </p>
            )}
            {jobs.map((job, index) => (
              <Draggable
                key={job.deal_id}
                draggableId={`install-${job.deal_id}`}
                index={index}
                isDragDisabled={!canAct || busy}
              >
                {(dragProvided, dragSnapshot) => (
                  <div
                    ref={dragProvided.innerRef}
                    {...dragProvided.draggableProps}
                    {...dragProvided.dragHandleProps}
                    className={`rounded-xl border border-l-4 p-3 shadow-sm transition-shadow ${TONE[status]} ${
                      dragSnapshot.isDragging ? "shadow-lg" : ""
                    }`}
                  >
                    <InstallJobCard
                      job={job}
                      busy={busy}
                      canAct={canAct}
                      onMove={(next) => onMove(job, next)}
                    />
                  </div>
                )}
              </Draggable>
            ))}
            {provided.placeholder}
          </div>
        )}
      </Droppable>
    </div>
  );
};
