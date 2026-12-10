import type { StaffRole } from "../types";

export const STAFF_ROLES: StaffRole[] = [
  "owner",
  "office_head",
  "manager",
  "designer",
  "shop_typography",
  "shop_wide_format",
  "shop_signs",
  "installer",
];

/** The roles the head of an office hands out: the roles of the office. The workshops and the installers belong to the company. */
export const OFFICE_STAFF_ROLES: StaffRole[] = [
  "office_head",
  "manager",
  "designer",
];
