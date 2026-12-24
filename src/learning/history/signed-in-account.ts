import { getSelectedProfileId, getToken } from "@/api/client";

/** Pin the identity before any requests. Queued storage events can all see
 * the last profile, so a later selection cannot identify an earlier request. */
export function signedInAccount() {
  const token = getToken();
  const profile = getSelectedProfileId();
  const unresolved = Boolean(token && !profile);
  let invalid = false;
  const changed = () => {
    invalid ||= getToken() !== token || getSelectedProfileId() !== profile;
    return invalid;
  };
  const check = (owner?: string) => {
    if (unresolved || changed() || (owner !== undefined && owner !== profile)) throw new Error("The account changed");
    return profile;
  };
  return { check, changed, unresolved };
}
