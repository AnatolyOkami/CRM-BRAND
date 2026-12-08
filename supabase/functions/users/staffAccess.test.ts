import { describe, expect, it } from "vitest";
import {
  canInvite,
  canManageTarget,
  type StaffActor,
  type StaffTarget,
} from "./staffAccess.ts";

const actor = (overrides: Partial<StaffActor> = {}): StaffActor => ({
  id: 1,
  administrator: false,
  officeId: null,
  isOfficeHead: false,
  ...overrides,
});
const target = (overrides: Partial<StaffTarget> = {}): StaffTarget => ({
  id: 2,
  office_id: null,
  isOwner: false,
  ...overrides,
});

describe("staff access", () => {
  it("lets the administrator invite and manage anybody", () => {
    expect(canInvite(actor({ administrator: true }))).toBe(true);
    expect(
      canManageTarget(
        actor({ administrator: true }),
        target({ office_id: 3, isOwner: true }),
      ),
    ).toBe(true);
  });

  it("lets the head of an office invite and manage the people of that office", () => {
    const head = actor({ isOfficeHead: true, officeId: 2 });
    expect(canInvite(head)).toBe(true);
    expect(canManageTarget(head, target({ office_id: 2 }))).toBe(true);
  });

  it("refuses the head of an office the people of another office, the shared staff and themselves", () => {
    const head = actor({ isOfficeHead: true, officeId: 2 });
    expect(canManageTarget(head, target({ office_id: 1 }))).toBe(false);
    expect(canManageTarget(head, target({ office_id: null }))).toBe(false);
    expect(canManageTarget(head, target({ id: 1, office_id: 2 }))).toBe(false);
    expect(canManageTarget(head, target({ office_id: 2, isOwner: true }))).toBe(
      false,
    );
  });

  it("refuses a manager, and a head without an office who is not an administrator", () => {
    expect(canInvite(actor({ officeId: 2 }))).toBe(false);
    expect(canInvite(actor({ isOfficeHead: true }))).toBe(false);
  });
});
