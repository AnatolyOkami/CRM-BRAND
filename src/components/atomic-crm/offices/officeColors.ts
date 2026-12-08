/** A soft colour for the label of an office, so that the three offices are told apart at a glance. */
const OFFICE_BADGE_CLASSES: Record<string, string> = {
  brend: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200",
  mix: "bg-lime-100 text-lime-800 dark:bg-lime-950 dark:text-lime-200",
  project:
    "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200",
};

const FALLBACK = "bg-muted text-muted-foreground";

export const officeBadgeClass = (code?: string | null) =>
  (code ? OFFICE_BADGE_CLASSES[code] : undefined) ?? FALLBACK;
