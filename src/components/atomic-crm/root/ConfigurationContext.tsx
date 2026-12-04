import { useMemo } from "react";
import { useStore } from "ra-core";

import type { DealStage, LabeledValue, NoteStatus } from "../types";
import {
  defaultConfiguration,
  defaultDealCategories,
  defaultDealStages,
} from "./defaultConfiguration";

export const CONFIGURATION_STORE_KEY = "app.configuration";

export interface ConfigurationContextValue {
  companySectors: LabeledValue[];
  currency: string;
  dealCategories: LabeledValue[];
  dealPipelineStatuses: string[];
  dealStages: DealStage[];
  noteStatuses: NoteStatus[];
  taskTypes: LabeledValue[];
  title: string;
  darkModeLogo: string;
  lightModeLogo: string;
}

/**
 * Stage codes belong to the system (database constraint, deal commands): the configuration can
 * only rename them. Stored settings with other codes, from an older version, never reach the board.
 */
export const normalizeDealStages = (stages?: DealStage[]): DealStage[] =>
  defaultDealStages.map((stage) => {
    const label = stages?.find((s) => s.value === stage.value)?.label?.trim();
    return { value: stage.value, label: label || stage.label };
  });

/** Products the company always sells: settings saved before they were added still offer them. */
const REQUIRED_DEAL_CATEGORIES = ["polygraphy"];

export const normalizeDealCategories = (
  categories: LabeledValue[] = [],
): LabeledValue[] => {
  const missing = defaultDealCategories.filter(
    (category) =>
      REQUIRED_DEAL_CATEGORIES.includes(category.value) &&
      !categories.some((stored) => stored.value === category.value),
  );
  return missing.length > 0 ? [...missing, ...categories] : categories;
};

export const useConfigurationContext = () => {
  const [config] = useStore<ConfigurationContextValue>(
    CONFIGURATION_STORE_KEY,
    defaultConfiguration,
  );
  // Merge with defaults so that missing fields in stored config
  // fall back to default values (e.g. when new settings are added)
  return useMemo(() => {
    const merged = { ...defaultConfiguration, ...config };
    return {
      ...merged,
      dealStages: normalizeDealStages(merged.dealStages),
      dealCategories: normalizeDealCategories(merged.dealCategories),
    };
  }, [config]);
};

export const useConfigurationUpdater = () => {
  const [, setConfig] = useStore<ConfigurationContextValue>(
    CONFIGURATION_STORE_KEY,
  );
  return setConfig;
};
