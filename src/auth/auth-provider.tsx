import { AuthContext } from "./auth-context";
import { useLocale } from "@/i18n/use-locale";
import { tr } from "@/i18n";
import {
  useState,
  useEffect,
  useCallback,
  type ReactNode,
} from "react";
import { useLocation, useNavigate } from "react-router-dom";
import * as authApi from "@/api/auth";
import {
  ApiError,
  clearToken,
  extractProfileIdFromPayload,
  getToken,
  setSelectedProfileId,
  setToken,
} from "@/api/client";
import type { AuthStatusResponse, AuthUser, PortalState } from "@/api/types";
import {
  isEmbeddedCourseLocation,
  isKnownEmbeddedCourseLocation,
} from "./embedded-course-access";

function isCredentialRejection(error: unknown): boolean {
  return error instanceof ApiError
    && (error.status === 401 || error.status === 403);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  useLocale();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [portal, setPortal] = useState<PortalState | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [token, setTokenState] = useState<string | null>(getToken());
  const [validating, setLoading] = useState(true);
  const navigate = useNavigate();
  const location = useLocation();
  const [embeddedCourse, setEmbeddedCourse] = useState(
    () => isKnownEmbeddedCourseLocation(location),
  );

  useEffect(() => {
    let active = true;
    void isEmbeddedCourseLocation(location).then((isEmbedded) => {
      if (active) setEmbeddedCourse(isEmbedded);
    });
    return () => {
      active = false;
    };
  }, [location]);

  // Centralised auth-fail handler: wipe token slots, clear React state,
  // and redirect to /login UNLESS we're already there (don't loop on the
  // login page itself when its own /api/auth/verify call rejects). The
  // initial-mount syncMe failure, the WS bridge's auth-1008 close, and
  // any future 401-from-a-long-poll path should all funnel through this
  // single helper so the SPA never lingers on an authenticated route
  // with a dead token.
  const failAuthAndRedirect = useCallback(() => {
    clearToken();
    setTokenState(null);
    setUser(null);
    setPortal(null);
    if (!["/login", "/", "/atlas", "/achievements", "/records", "/report"].includes(location.pathname) && !location.pathname.startsWith("/course/")) {
      navigate("/login", { replace: true });
    }
  }, [navigate, location.pathname]);

  const syncMe = useCallback(() => authApi.me().then((resp) => {
    setUser(resp.user);
    setPortal(resp.portal);
    const maybeProfileId = extractProfileIdFromPayload(resp);
    if (maybeProfileId) {
      setSelectedProfileId(maybeProfileId);
    } else if (typeof window !== "undefined") {
      // Issue #111.3: when `/me` returns no profile, clear any stale
      // `selected_profile` from localStorage. Pre-fix the persisted
      // value lingered across accounts/hosts and leaked into the
      // header on subsequent requests, producing wrong-profile
      // history reads and surprise 403s.
      try {
        window.localStorage.removeItem("selected_profile");
      } catch {
        // ignore — localStorage may be unavailable in some sandbox modes
      }
    }
    return resp;
  }, (err: unknown) => {
    // /api/auth/me may not exist on older backends (returns 404).
    // Don't treat a missing endpoint as an auth failure — keep the
    // token alive. Genuine auth rejections (401/403) are already
    // handled by the request() function's token reaper.
    const msg = err instanceof Error ? err.message : String(err);
    if ((err instanceof ApiError && err.status === 404)
      || msg.includes("404")
      || msg.includes("not_found")) {
      return undefined;
    }
    throw err;
  }), []);

  useEffect(() => {
    authApi.status().then(setAuthStatus).catch(() => {
      // Best-effort bootstrap for login UI. Ignore network/auth-status failures.
    });
  }, []);

  useEffect(() => {
    // Embedded course playback is account-independent. Cloud-backed
    // bridges may still report an auth rejection while the offline lesson is
    // open; do not let that optional path eject the learner to the login page.
    if (embeddedCourse || !token || user) return;
    syncMe()
      .catch((error: unknown) => {
        // A meeting-room VPN can briefly drop while video/audio is loading.
        // Keep the stored credential unless the auth endpoint explicitly says
        // it is invalid; a fetch failure, timeout, proxy 5xx, or captive portal
        // response must not eject the user into the sign-in flow.
        if (isCredentialRejection(error)) failAuthAndRedirect();
      })
      .finally(() => setLoading(false));
  }, [token, user, syncMe, failAuthAndRedirect, embeddedCourse]);

  const revalidate = useCallback(async () => {
    if (embeddedCourse) return;
    // Caller flagged that an authenticated request was rejected; re-run
    // the canonical auth probe and let `failAuthAndRedirect` handle the
    // cleanup if the token is genuinely dead. If syncMe succeeds, the
    // rejection was for a different reason (server-side bug, transient
    // race) and we leave the session intact.
    try {
      await syncMe();
    } catch (error: unknown) {
      if (isCredentialRejection(error)) failAuthAndRedirect();
    }
  }, [syncMe, failAuthAndRedirect, embeddedCourse]);

  // Issue #111.1: subscribe to the WS bridge's `crew:auth_expired`
  // signal so an auth-rejected handshake (server close-code 1008)
  // immediately runs the revalidate path. Pre-fix the bridge silently
  // retried forever and the user sat on a dead /chat with no signal
  // to re-login. The bridge fires this event once per auth-rejected
  // close; revalidate() probes `/api/auth/me` — if the token is
  // genuinely dead, it clears tokens and navigates to /login.
  useEffect(() => {
    function onAuthExpired() {
      void revalidate();
    }
    window.addEventListener("crew:auth_expired", onAuthExpired);
    return () => {
      window.removeEventListener("crew:auth_expired", onAuthExpired);
    };
  }, [revalidate]);

  const login = useCallback(async (email: string, code: string) => {
    const resp = await authApi.verify(email, code);
    if (resp.ok && resp.token && resp.user) {
      setToken(resp.token);
      setTokenState(resp.token);
      await syncMe();
    } else {
      throw new Error(resp.message || tr("Login failed"));
    }
  }, [syncMe]);

  const loginWithToken = useCallback(async (t: string) => {
    setToken(t, true);
    setTokenState(t);
    // Validate the token by calling /me.
    try {
      await syncMe();
    } catch (err) {
      // Any error (auth rejection, network error, etc.) — reject the login attempt
      clearToken();
      setTokenState(null);
      setUser(null);
      setPortal(null);
      // Rethrow the ORIGINAL error so callers keep structural info (e.g.
      // ApiError.status 401 → "wrong token" copy) instead of a flattened
      // message string.
      throw err instanceof Error ? err : new Error(tr("Token validation failed"));
    }
  }, [syncMe]);

  // No-password solo login. The server only honours these on a Local-mode
  // host that opted in (`--solo`) when reached over a non-proxied loopback
  // connection; otherwise they 403/404, so the SPA can never land a session
  // it shouldn't. `setToken(_, false)` stores under the session-token slot.
  const soloLogin = useCallback(async () => {
    const resp = await authApi.soloLogin();
    setToken(resp.token);
    setTokenState(resp.token);
    setUser(resp.user);
    // Refine portal/profile from /me; the token already unblocks AuthGuard.
    try {
      await syncMe();
    } catch {
      // best-effort refine
    }
  }, [syncMe]);

  const soloCreate = useCallback(
    async (body: { name: string; username?: string; email?: string }) => {
      const resp = await authApi.soloCreate(body);
      setToken(resp.token);
      setTokenState(resp.token);
      // Establish the principal from the create result so the UI has a user
      // even if /me fails. The local solo owner is created with the admin
      // role server-side. (AuthGuard gates on the token, so the app loads
      // regardless, but this keeps user-dependent chrome populated.)
      setUser({
        id: resp.user_id,
        email: resp.email,
        name: resp.name,
        role: "admin",
        created_at: new Date().toISOString(),
        last_login_at: null,
      });
      try {
        await syncMe();
      } catch {
        // best-effort refine
      }
    },
    [syncMe],
  );

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      // ignore
    }
    clearToken();
    setTokenState(null);
    setUser(null);
    setPortal(null);
  }, []);

  const loading = validating && !embeddedCourse && Boolean(token) && !user;
  return (
    <AuthContext.Provider
      value={{ user, portal, authStatus, token, loading, login, loginWithToken, soloLogin, soloCreate, logout, revalidate }}
    >
      {children}
    </AuthContext.Provider>
  );
}
