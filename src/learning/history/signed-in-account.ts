import { getSelectedProfileId, getToken } from "@/api/client";

/** Pin the first known profile for this login. Once invalid, even switching
 * back cannot revive work that crossed an account boundary. */
export function signedInAccount() {
  const token = getToken();
  let profile = getSelectedProfileId();
  let invalid = false;
  const changed = () => {
    const now = getSelectedProfileId();
    profile ??= now;
    invalid ||= getToken() !== token || now !== profile;
    return invalid;
  };
  const check = (owner?: string) => {
    if (changed() || (owner !== undefined && owner !== profile)) throw new Error("The account changed");
    return profile;
  };
  return { check, changed };
}
