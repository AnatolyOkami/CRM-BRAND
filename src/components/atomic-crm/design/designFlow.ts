/** The design stages of the deal, in the order of the work. */
export const DESIGN_STAGES = [
  "design-task",
  "design-in-progress",
  "design-ready",
  "approval",
  "approved",
] as const;

export type DesignStage = (typeof DESIGN_STAGES)[number];

export const isDesignStage = (stage: string): stage is DesignStage =>
  (DESIGN_STAGES as readonly string[]).includes(stage);

export interface DesignStep {
  /** The stage the button moves the deal to */
  to: string;
  labelKey: string;
  /** The usual next step is the main button, the others are quiet */
  main: boolean;
}

/**
 * The buttons of the design in the card of the deal. A step is one server command; the server
 * checks who may do it: the designer inside the design stages, the sales people everywhere.
 */
export const getDesignSteps = (
  stage: string,
  who: { canSell: boolean; canDesign: boolean },
): DesignStep[] => {
  const steps: DesignStep[] = [];
  const add = (to: string, labelKey: string, main = false) =>
    steps.push({ to, labelKey, main });

  switch (stage) {
    case "order":
      // the manager puts the task for the designer
      if (who.canSell) add("design-task", "crm.design.put_task", true);
      break;
    case "design-task":
      add("design-in-progress", "crm.design.take", true);
      break;
    case "design-in-progress":
      add("design-ready", "crm.design.layout_ready", true);
      break;
    case "design-ready":
      add("approval", "crm.design.start_approval", true);
      add("design-in-progress", "crm.design.back_to_work");
      break;
    case "approval":
      add("approved", "crm.design.approved", true);
      add("design-in-progress", "crm.design.back_to_work");
      break;
    case "approved":
      add("approval", "crm.design.back_to_approval");
      break;
    default:
      break;
  }
  // a person who neither sells nor designs gets no buttons
  return who.canSell || who.canDesign ? steps : [];
};

/**
 * The stages a person may move the deal to from a dropdown in its card, besides the usual next step. The
 * sales people choose among the work stages from the processing on; a designer among the design stages.
 */
export const getMoveTargets = (
  stage: string,
  who: { canSell: boolean; canDesign: boolean },
): string[] => {
  const salesStages = ["processing", "order", ...DESIGN_STAGES];
  if (who.canSell) {
    return salesStages.includes(stage)
      ? salesStages.filter((target) => target !== stage)
      : [];
  }
  if (who.canDesign && isDesignStage(stage)) {
    return DESIGN_STAGES.filter((target) => target !== stage);
  }
  return [];
};

export interface PartsSummary {
  total: number;
  approved: number;
}

/** "2 of 3 parts approved" for the card; nothing when the deal has no parts. */
export const summarizeParts = (
  parts: { approved: boolean }[],
): PartsSummary => ({
  total: parts.length,
  approved: parts.filter((part) => part.approved).length,
});

/** The category of the deals that are only printed and picked up: nothing to mount. */
const PRINT_ONLY_CATEGORIES = ["polygraphy"];

/**
 * False for a deal made only of printed products (polygraphy): it is picked up, so the installation data
 * is neither asked nor shown. A deal without a category is treated as one that may need installing.
 */
export const dealNeedsInstall = (deal: { categories?: string[] | null }) => {
  const categories = deal.categories ?? [];
  return (
    categories.length === 0 ||
    categories.some((category) => !PRINT_ONLY_CATEGORIES.includes(category))
  );
};

export interface InstallFields {
  install_address?: string | null;
  install_when?: string | null;
  install_date?: string | null;
  install_time?: string | null;
  install_contact_name?: string | null;
  install_contact_phone?: string | null;
}

export const INSTALL_FIELD_KEYS = [
  "install_address",
  "install_date",
  "install_contact_name",
  "install_contact_phone",
] as const;

/** The fields of the installation data that are still empty: the installer sees them as missing. */
export const missingInstallFields = (deal: InstallFields) =>
  INSTALL_FIELD_KEYS.filter((key) => !deal[key]?.trim());
