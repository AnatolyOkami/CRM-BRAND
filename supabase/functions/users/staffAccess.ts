// Who may create and change which account in the users function. No runtime imports, so that the same code runs
// in Deno and in the unit tests. The database enforces the same rules for the roles (private.can_manage_staff).

export type StaffActor = {
  id: number;
  administrator: boolean;
  officeId: number | null;
  isOfficeHead: boolean;
};

export type StaffTarget = {
  id: number;
  office_id: number | null;
  isOwner: boolean;
};

/** The owner and the administrator manage the people of the whole company. */
export const managesCompany = (actor: StaffActor): boolean =>
  actor.administrator;

/** The head of an office manages the people of that office. */
export const managesOffice = (actor: StaffActor): boolean =>
  !actor.administrator && actor.isOfficeHead && actor.officeId !== null;

export const canInvite = (actor: StaffActor): boolean =>
  managesCompany(actor) || managesOffice(actor);

/** Whether the actor may switch off, rename or re-address somebody else's account. */
export const canManageTarget = (
  actor: StaffActor,
  target: StaffTarget,
): boolean => {
  if (managesCompany(actor)) return true;
  return (
    managesOffice(actor) &&
    target.id !== actor.id &&
    target.office_id === actor.officeId &&
    !target.isOwner
  );
};
