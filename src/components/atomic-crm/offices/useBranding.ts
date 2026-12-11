import { useGetIdentity, useStore } from "ra-core";

import { useConfigurationContext } from "../root/ConfigurationContext";
import { OFFICE_LOGOS } from "./officeLogos";
import { useOffices } from "./useOffices";

interface StoredListParams {
  filter?: { office_id?: number | string };
}

/**
 * The logo and the name the signed-in person sees: the ones of the own office, so that everybody knows whose
 * account it is. People who work for every office see the logo of the office picked in the board filter, and
 * the default company logo (Brend Media) while no office is picked.
 */
export const useBranding = () => {
  const { darkModeLogo, lightModeLogo, title } = useConfigurationContext();
  const { data: identity } = useGetIdentity();
  const [boardParams] = useStore<StoredListParams>("deals.listParams", {});
  const { byId } = useOffices();

  const pickedOfficeId = boardParams?.filter?.office_id;
  const pickedOffice = identity?.officeCode
    ? undefined
    : byId(pickedOfficeId != null ? Number(pickedOfficeId) : undefined);
  const officeCode =
    (identity?.officeCode as string | null | undefined) ??
    (pickedOffice?.code as string | undefined);
  const officeName =
    (identity?.officeName as string | null | undefined) ??
    (pickedOffice?.name as string | undefined);
  const logos = officeCode ? OFFICE_LOGOS[officeCode] : undefined;
  return {
    darkModeLogo: logos?.dark ?? darkModeLogo,
    lightModeLogo: logos?.light ?? lightModeLogo,
    title: officeName ?? title,
  };
};
