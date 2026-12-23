import { getSelectedProfileId, getToken } from "@/api/client";

/**
 * The account in use now, as a check for later: it throws once another one is, before anything of the first is stored or
 * shown there. A profile that only becomes known in the meantime is the same login's. With an `owner`, the account the
 * service named, it also throws until this device knows that account as the one signed in.
 */
export function signedInAccount(): (owner?: string) => void {
  const token = getToken(), profile = getSelectedProfileId();
  return (owner) => {
    const now = getSelectedProfileId();
    if (getToken() !== token || (profile !== null && now !== profile) || (owner !== undefined && now !== owner)) throw new Error("The account changed");
  };
}
