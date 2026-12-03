import type { ProductionShop, StaffMember, StaffRole } from "../types";

/** Who may be responsible for a deal: sales people, designers, the office head and the owner. */
export const RESPONSIBLE_ROLES: StaffRole[] = [
  "manager",
  "office_head",
  "designer",
  "owner",
];

export const staffName = (
  member: Pick<StaffMember, "first_name" | "last_name" | "id">,
) => {
  const name = [member.first_name, member.last_name]
    .map((part) => part?.trim())
    .filter((part) => part && part !== "Pending")
    .join(" ");
  return name || `#${member.id}`;
};

export const staffWithRoles = (staff: StaffMember[], roles: StaffRole[]) =>
  staff.filter((member) => member.roles.some((role) => roles.includes(role)));

/** The role of the people of a workshop, e.g. "wide-format" -> "shop_wide_format". */
export const shopRole = (shop: ProductionShop): StaffRole =>
  `shop_${shop.replace("-", "_")}` as StaffRole;
