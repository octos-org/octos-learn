import { getSelectedProfileId, getToken } from "@/api/client";

/**
 * The account in use now, as a check for later: it throws once another one is, before anything of the first is stored or
 * shown there. A profile that only becomes known in the meantime is the same login's.
 */
export function signedInAccount(): () => void {
  const token = getToken(), profile = getSelectedProfileId();
  return () => {
    if (getToken() !== token || (profile !== null && getSelectedProfileId() !== profile)) throw new Error("The account changed");
  };
}
