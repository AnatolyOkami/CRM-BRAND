import { describe, expect, it } from "vitest";

import type { StaffMember } from "../types";
import {
  RESPONSIBLE_ROLES,
  shopRole,
  staffName,
  staffWithRoles,
} from "./staff";

const person = (id: number, roles: StaffMember["roles"]): StaffMember => ({
  id,
  first_name: `Name${id}`,
  last_name: "Last",
  roles,
});

describe("staff helpers", () => {
  it("offers managers, designers, the office head and the owner as responsible people", () => {
    const staff = [
      person(1, ["manager"]),
      person(2, ["designer"]),
      person(3, ["shop_signs"]),
      person(4, ["installer"]),
      person(5, ["office_head", "manager"]),
    ];

    const ids = staffWithRoles(staff, RESPONSIBLE_ROLES).map((p) => p.id);

    expect(ids).toEqual([1, 2, 5]);
  });

  it("names a person from the first and the last name, skipping the placeholder of a new account", () => {
    expect(staffName(person(7, []))).toBe("Name7 Last");
    expect(
      staffName({ id: 8, first_name: "Pending", last_name: "Pending" }),
    ).toBe("#8");
  });

  it("maps a workshop to the role of its people", () => {
    expect(shopRole("typography")).toBe("shop_typography");
    expect(shopRole("wide-format")).toBe("shop_wide_format");
    expect(shopRole("signs")).toBe("shop_signs");
  });
});
