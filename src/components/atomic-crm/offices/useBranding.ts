import { useGetIdentity } from "ra-core";

import { useConfigurationContext } from "../root/ConfigurationContext";
import { OFFICE_LOGOS } from "./officeLogos";

/**
 * The logo and the name the signed-in person sees: the ones of the own office, so that everybody knows whose
 * account it is. People who work for every office see the logo of the company.
 */
export const useBranding = () => {
  const { darkModeLogo, lightModeLogo, title } = useConfigurationContext();
  const { data: identity } = useGetIdentity();
  const logos = identity?.officeCode
    ? OFFICE_LOGOS[identity.officeCode as string]
    : undefined;
  return {
    darkModeLogo: logos?.dark ?? darkModeLogo,
    lightModeLogo: logos?.light ?? lightModeLogo,
    title: (identity?.officeName as string | undefined) ?? title,
  };
};
