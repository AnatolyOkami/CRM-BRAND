import { useGetIdentity } from "ra-core";

import { useOffices } from "./useOffices";

/**
 * True for somebody who works for every office (the owner, the administrator): what they create has to be
 * given to an office. A person of one office always creates for the own one.
 */
export const useNeedsOffice = () => {
  const { data: identity } = useGetIdentity();
  const { offices } = useOffices();
  return identity != null && identity.officeId == null && offices.length > 0;
};
