import brendDark from "../root/logos/offices/brend-dark.svg";
import brendLight from "../root/logos/offices/brend-light.svg";
import mixDark from "../root/logos/offices/mix-dark.svg";
import mixLight from "../root/logos/offices/mix-light.svg";
import projectDark from "../root/logos/offices/project-dark.svg";
import projectLight from "../root/logos/offices/project-light.svg";

export interface OfficeLogos {
  /** Shown on a light page: dark artwork */
  light: string;
  /** Shown on a dark page: light artwork */
  dark: string;
}

/** The logos of the offices by office code; an office without an entry falls back to the company logo. */
export const OFFICE_LOGOS: Record<string, OfficeLogos> = {
  brend: { light: brendLight, dark: brendDark },
  mix: { light: mixLight, dark: mixDark },
  project: { light: projectLight, dark: projectDark },
};
