import { useLocale } from "@/i18n/use-locale";
import { localizedCatalog, tr } from "@/i18n";
import { Award, Gamepad2, Landmark, LogOut, ScrollText, Settings, Sparkles } from "lucide-react";
import { useState, type KeyboardEvent, type ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";

import { useAuth } from "@/auth/auth-context";
import { LanguageSwitch } from "@/i18n/language-switch";

import "../course-launcher.css";
import "./academy.css";

/** The academy's places. The hall is the home page; each other place is its
 * own page so it can be opened, bookmarked and shown on a large screen. */
export const ACADEMY_PLACES = localizedCatalog([
  { to: "/", label: "大厅", end: true, icon: Landmark },
  { to: "/atlas", label: "星图", end: false, icon: Sparkles },
  { to: "/achievements", label: "成就", end: false, icon: Award },
  { to: "/records", label: "记录", end: false, icon: ScrollText },
] as const);

/**
 * The Arcade's place in the navigation (docs/ARCADE_PLAN.md §5.1), behind a
 * build flag until the owner turns it on by default (§10, M6). It shows
 * without an account too, because the Arcade needs no login or server. The
 * side-by-side TV test build turns it on (android/README.md).
 */
export const ARCADE_ENTRY_ENABLED = import.meta.env.VITE_ARCADE_ENTRY === "true";

// Let a keyboard or remote move across the places without activating a page.
function moveBetweenPlaces(event: KeyboardEvent<HTMLElement>) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const links = Array.from(event.currentTarget.querySelectorAll("a"));
  const index = links.findIndex(link => link === event.target);
  const next = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: links.length - 1 }[event.key];
  if (index === -1 || next === undefined || !links[next]) return;
  event.preventDefault();
  links[next].focus();
}

export function AcademyHeader({ arcadeEntry = ARCADE_ENTRY_ENABLED, guestAction }: { arcadeEntry?: boolean; guestAction?: ReactNode } = {}) {
  useLocale();
  const { token, logout } = useAuth();
  const [loggingOut, setLoggingOut] = useState(false);
  return (
    <header className="academy-header">
      <Link to="/" className="academy-brand" aria-label={tr("Octos Learn，回到大厅")}>
        <img src="/images/octos-logo-color.svg" alt="" />
        <span>Octos Learn</span>
      </Link>
      <nav className="academy-places" aria-label={tr("学院")} onKeyDown={moveBetweenPlaces}>
        {ACADEMY_PLACES.map((place) => (
          <NavLink key={place.to} to={place.to} end={place.end}><place.icon size={17} aria-hidden="true" />{place.label}</NavLink>
        ))}
        {arcadeEntry && <NavLink to="/arcade"><Gamepad2 size={17} aria-hidden="true" />{tr("游戏厅")}</NavLink>}
      </nav>
      <nav className="academy-account" aria-label={tr("账户")}>
        <LanguageSwitch />
        {token ? (
          <>
            <Link to="/settings"><Settings size={17} aria-hidden="true" /> {tr("设置")}</Link>
            <button
              type="button"
              disabled={loggingOut}
              onClick={() => {
                setLoggingOut(true);
                void logout().finally(() => setLoggingOut(false));
              }}
            >
              <LogOut size={17} aria-hidden="true" />
              {loggingOut ? tr("正在退出…") : tr("退出")}
            </button>
          </>
        ) : (
          <>{guestAction}<Link to="/login">{tr("登录")}</Link></>
        )}
      </nav>
    </header>
  );
}
