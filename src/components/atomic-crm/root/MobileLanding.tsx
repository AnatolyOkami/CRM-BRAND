import { useGetIdentity } from "ra-core";
import { Navigate } from "react-router";

import { MobileHome } from "../dashboard/MobileHome";
import {
  hasDesignerRole,
  hasInstallerRole,
  hasProductionRole,
  hasSalesRole,
} from "../providers/commons/canAccess";

/**
 * The first screen on a phone: the sales people get the dashboard, the other roles go to their own
 * screen (the dashboard reads the contacts, which they have no access to).
 */
export const MobileLanding = () => {
  const { identity, isPending } = useGetIdentity();
  if (isPending) return null;
  const roles = identity?.roles;
  if (hasSalesRole(roles)) return <MobileHome />;
  if (hasDesignerRole(roles)) return <Navigate to="/deals" replace />;
  if (hasProductionRole(roles)) return <Navigate to="/production" replace />;
  if (hasInstallerRole(roles)) return <Navigate to="/installation" replace />;
  return <MobileHome />;
};
