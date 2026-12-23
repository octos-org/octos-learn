import { useSyncExternalStore } from "react";
import { getSelectedProfileId, getToken } from "@/api/client";

const IDENTITY_EVENTS = ["octos:identity-changed", "crew:token_cleared", "storage"] as const;
/** Calls `changed` when another account may have signed in, here or in another page. Returns how to stop. */
export function onIdentityChange(changed: () => void): () => void {
  for (const name of IDENTITY_EVENTS) window.addEventListener(name, changed);
  return () => { for (const name of IDENTITY_EVENTS) window.removeEventListener(name, changed); };
}
/** The login in use now; it changes when another account signs in, here or in another page. */
export const useSignedInToken = (): string | null => useSyncExternalStore(onIdentityChange, getToken);
/** The account whose boards are listed here, as far as this device knows. */
export const useSelectedProfile = (): string | null => useSyncExternalStore(onIdentityChange, getSelectedProfileId);
