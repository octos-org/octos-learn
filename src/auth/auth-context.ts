import { createContext, useContext } from "react";
import type { AuthStatusResponse, AuthUser, PortalState } from "@/api/types";

interface AuthState {
  user: AuthUser | null;
  portal: PortalState | null;
  authStatus: AuthStatusResponse | null;
  token: string | null;
  loading: boolean;
  login: (email: string, code: string) => Promise<void>;
  loginWithToken: (token: string) => Promise<void>;
  /** No-password solo re-login for the existing local owner. Rejects with an
   *  "HTTP 404" error when no solo profile exists yet — the caller then shows
   *  the create form. */
  soloLogin: () => Promise<void>;
  /** Onboard a local profile AND log in (no password). The server derives
   *  username/email from `name` when omitted. */
  soloCreate: (body: { name: string; username?: string; email?: string }) => Promise<void>;
  logout: () => Promise<void>;
  /** Re-validate the stored token against `/api/auth/me`. Call this from
   *  any code path that sees an authenticated request rejected (e.g. the
   *  WS bridge's close-with-1008, a 401 from a long-lived poll). On
   *  an explicit 401/403 it wipes localStorage + redirects the user to
   *  `/login`. Network failures and server errors preserve the session. */
  revalidate: () => Promise<void>;
}

export const AuthContext = createContext<AuthState | null>(null);

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
