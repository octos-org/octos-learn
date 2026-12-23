import { useSyncExternalStore } from "react";
import { getToken } from "@/api/client";

const IDENTITY_EVENTS = ["octos:identity-changed", "crew:token_cleared", "storage"] as const;
function subscribeIdentity(changed: () => void) {
  for (const name of IDENTITY_EVENTS) window.addEventListener(name, changed);
  return () => { for (const name of IDENTITY_EVENTS) window.removeEventListener(name, changed); };
}
/** The login in use now; it changes when another account signs in, here or in another page. */
export const useSignedInToken = (): string | null => useSyncExternalStore(subscribeIdentity, getToken);
