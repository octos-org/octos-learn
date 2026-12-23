import { localizedCatalog, tr } from "@/i18n";
import { useLocale } from "@/i18n/use-locale";
import { Fragment, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "@/auth/auth-context";
import {
  User,
  Cpu,
  Loader2,
  Settings as SettingsIcon,
  Volume2,
  ShieldCheck,
  KeyRound,
  GraduationCap,
  Search,
  Moon,
  Sun,
  Bug,
  BookHeart,
  FlaskConical,
  Backpack,
} from "lucide-react";
import { StudioTopbar } from "@/components/studio-topbar";
import { useTheme } from "@/hooks/use-theme";
import { getMyProfile, type Profile } from "./settings-api";
import { ProfileTab } from "./profile-tab";
import { LlmTab } from "./llm-tab";
import { ApiKeysTab } from "./api-keys-tab";
import { VoiceTab } from "./voice-tab";
import { AuthenticationTab } from "./authentication-tab";
import { TeachersTab } from "./teachers-tab";
import { LearnerProfileTab } from "./learner-profile-tab";
import { TeacherMemoryTab } from "./teacher-memory-tab";
import { DeveloperTab } from "./developer-tab";
import { ExperimentsTab } from "./experiments-tab";

type TabId =
  | "profile"
  | "llm"
  | "api-keys"
  | "voice"
  | "learner"
  | "teachers"
  | "memory"
  | "authentication"
  | "experiments"
  | "developer";

type TabGroup = "personal" | "learning" | "system" | "developer";

interface TabDef {
  id: TabId;
  label: string;
  icon: typeof User;
  adminOnly?: boolean;
  group: TabGroup;
}

const TAB_GROUPS: Array<{ id: TabGroup; label: string }> = localizedCatalog([
  { id: "personal", label: "Personal" },
  { id: "learning", label: "Learning" },
  { id: "system", label: "Access" },
  { id: "developer", label: "Developer" },
]);

const TABS: TabDef[] = localizedCatalog([
  { id: "profile", label: "Profile", icon: User, group: "personal" },
  { id: "learner", label: "学生档案", icon: Backpack, group: "personal" },
  { id: "teachers", label: "我的老师", icon: GraduationCap, group: "personal" },
  { id: "memory", label: "老师记得的事", icon: BookHeart, group: "personal" },
  { id: "llm", label: "LLM", icon: Cpu, group: "learning" },
  { id: "voice", label: "Voice", icon: Volume2, group: "learning" },
  { id: "api-keys", label: "API Keys", icon: KeyRound, group: "learning" },
  { id: "experiments", label: "实验功能", icon: FlaskConical, group: "learning" },
  { id: "authentication", label: "Authentication", icon: ShieldCheck, adminOnly: true, group: "system" },
  { id: "developer", label: "Developer Options", icon: Bug, group: "developer" },
]);

function SettingsThemeButton() {
  useLocale();
  const { theme, toggleTheme } = useTheme();
  const label = theme === "dark" ? tr("Light mode") : tr("Dark mode");
  return (
    <button
      type="button"
      onClick={toggleTheme}
      className="glass-icon-button p-2.5"
      title={label}
      aria-label={label}
    >
      {theme === "dark" ? <Sun size={20} /> : <Moon size={20} />}
    </button>
  );
}

function asTabId(value: string | null): TabId | null {
  if (value === "debug") return "developer";
  // The teachers page and the old Learning Companion tab both live here now.
  if (value === "companion") return "teachers";
  return TABS.some((tab) => tab.id === value) ? value as TabId : null;
}

function accessibleTabId(
  value: string | null,
  canAccessAdminPortal: boolean,
): TabId {
  const id = asTabId(value);
  if (!id) return "profile";
  const tab = TABS.find((entry) => entry.id === id);
  return tab?.adminOnly && !canAccessAdminPortal ? "profile" : id;
}

export function AdminSettingsPage() {
  useLocale();
  const { portal } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const canAccessAdminPortal = Boolean(portal?.can_access_admin_portal);
  const [activeTab, setActiveTab] = useState<TabId>(
    () => accessibleTabId(searchParams.get("tab"), canAccessAdminPortal),
  );
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  // Self-service `/api/my/*` routes are bound to the authenticated identity;
  // `X-Profile-Id` is not an authorized target selector. Keep this surface on
  // that identity unless it is migrated wholesale to explicit admin profile
  // endpoints, otherwise a dropdown can display one profile while saving
  // another.
  useEffect(() => {
    let cancelled = false;
    getMyProfile().then((data) => {
      if (!cancelled) {
        setProfile(data);
        setLoading(false);
      }
    });
    return () => { cancelled = true; };
  }, []);

  // Render-phase adjustment (the docs' "adjusting state when props change"
  // pattern): adopt a ?tab= change from the URL exactly once per params
  // change, so back/forward and deep links work without effect cascades.
  const [lastTabAccessKey, setLastTabAccessKey] = useState<string | null>(null);
  const tabParam = searchParams.get("tab");
  const tabAccessKey = `${tabParam ?? ""}:${canAccessAdminPortal}`;
  if (tabAccessKey !== lastTabAccessKey) {
    setLastTabAccessKey(tabAccessKey);
    const nextTab = accessibleTabId(tabParam, canAccessAdminPortal);
    if (nextTab !== activeTab) {
      setActiveTab(nextTab);
    }
  }

  const selectTab = (id: TabId) => {
    setActiveTab(id);
    const next = new URLSearchParams(searchParams);
    if (id === "profile") next.delete("tab");
    else next.set("tab", id);
    setSearchParams(next, { replace: true });
  };

  const isAdminOnlyTab = activeTab === "authentication";

  // Keep the settings rail searchable even though the standalone product
  // intentionally exposes only the controls needed by the learning canvas.
  const [tabQuery, setTabQuery] = useState("");
  const q = tabQuery.trim().toLowerCase();
  const searching = q.length > 0;
  const accessibleTabs = TABS.filter(
    (t) => !t.adminOnly || portal?.can_access_admin_portal,
  );
  const matchedTabs = searching
    ? accessibleTabs.filter(
        (t) =>
          t.label.toLowerCase().includes(q) ||
          tr(t.label, {}, "zh-CN").toLowerCase().includes(q) ||
          tr(t.label, {}, "en-US").toLowerCase().includes(q) ||
          ["zh-CN", "en-US"].some(language => tr(TAB_GROUPS.find(g => g.id === t.group)?.label ?? "", {}, language as "zh-CN" | "en-US").toLowerCase().includes(q)) ||
          (t.id === "developer" &&
            (q.includes("debug") || q.includes("jev") || q.includes(tr("调")))),
      )
    : accessibleTabs;

  const renderTabButton = ({ id, label, icon: Icon, adminOnly }: TabDef) => (
    <button
      key={id}
      onClick={() => selectTab(id)}
      data-active={activeTab === id ? "true" : undefined}
      className="settings-tab-button flex w-full items-center gap-3 rounded-lg border px-4 py-3 text-left text-sm font-medium transition max-md:w-auto max-md:shrink-0 max-md:px-3"
    >
      <Icon size={16} className="shrink-0" />
      {label}
      {adminOnly && (
        <span className="ml-auto shrink-0 rounded-full bg-accent/10 px-2 py-0.5 text-[10px] uppercase tracking-wide text-accent">
          {tr("Admin")}</span>
      )}
    </button>
  );

  return (
    <div className="studio-shell settings-shell flex h-screen flex-col overflow-hidden">
      <StudioTopbar
        // Predictable exit: /settings has no in-page navigation, so the
        // back affordance always returns to the workspace home instead of
        // relying on history (which can leave the app when deep-linked).
        onBack={() => navigate("/")}
        icon={SettingsIcon}
        context="Octos Learn"
        title={tr("Settings")}
        subtitle={tr("Profile, teachers, models, voice, and access")}
        actions={
          <><button className="text-sm text-accent" onClick={()=>navigate("/setup")}>{tr("新手设置白板")}</button><SettingsThemeButton /></>
        }
      />

      {loading ? (
        <div className="flex flex-1 items-center justify-center">
          <Loader2 size={24} className="animate-spin text-muted" />
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 overflow-hidden max-md:flex-col">
          <aside className="workbench-rail settings-rail w-60 shrink-0 overflow-y-auto px-3 py-4 max-md:w-full max-md:overflow-x-auto max-md:overflow-y-hidden max-md:border-b max-md:border-r-0 max-md:py-2">
            <div className="px-1 pb-2">
              <div className="relative">
                <Search
                  size={13}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted/60"
                />
                <input
                  data-testid="settings-tab-search"
                  value={tabQuery}
                  onChange={(e) => setTabQuery(e.target.value)}
                  placeholder={tr("Find a setting...")}
                  aria-label={tr("Find a setting")}
                  className="w-full rounded-[12px] border border-border bg-surface-container py-2 pl-8 pr-3 text-sm text-text outline-none placeholder:text-muted/60 focus:border-accent"
                />
              </div>
            </div>
            <div className="settings-tab-strip space-y-1 max-md:flex max-md:min-w-max max-md:gap-2 max-md:space-y-0">
              {matchedTabs.length === 0 ? (
                <div className="whitespace-nowrap px-3 py-4 text-xs text-muted/70">
                  {tr("No settings match \"")}{tabQuery}"
                </div>
              ) : searching ? (
                matchedTabs.map(renderTabButton)
              ) : (
                TAB_GROUPS.map((group) => {
                  const groupTabs = matchedTabs.filter(
                    (t) => t.group === group.id,
                  );
                  if (groupTabs.length === 0) return null;
                  return (
                    <Fragment key={group.id}>
                      <div className="hidden pt-3 md:block">
                        <div className="shell-kicker px-2 pb-1">
                          {group.label}
                        </div>
                      </div>
                      {groupTabs.map(renderTabButton)}
                    </Fragment>
                  );
                })
              )}
            </div>
          </aside>

          <main className="settings-main min-w-0 flex-1 overflow-y-auto px-8 py-6 max-md:px-4 max-md:py-4">
            {/* The teachers tab shows big portrait cards; it uses the academy
                pages' width (1400px) rather than the form column. */}
            <div className={`mx-auto ${activeTab === "teachers" ? "max-w-[1400px]" : isAdminOnlyTab ? "max-w-4xl" : "max-w-3xl"}`}>
              {activeTab === "authentication" && portal?.can_access_admin_portal && <AuthenticationTab />}

              {activeTab === "developer" ? (
                <DeveloperTab />
              ) : activeTab === "experiments" ? (
                <ExperimentsTab />
              ) : activeTab === "learner" ? (
                <LearnerProfileTab />
              ) : activeTab === "teachers" ? (
                <TeachersTab />
              ) : !isAdminOnlyTab && profile ? (
                <>
                  {activeTab === "profile" && (
                    <ProfileTab
                      profile={profile}
                      onProfileUpdated={setProfile}
                      canDeleteProfile={Boolean(portal?.can_access_admin_portal)}
                    />
                  )}
                  {activeTab === "memory" && <TeacherMemoryTab key={profile.id} profileId={profile.id} />}
                  {activeTab === "llm" && (
                    <LlmTab profile={profile} onProfileUpdated={setProfile} />
                  )}
                  {activeTab === "api-keys" && (
                    <ApiKeysTab
                      key={profile.id}
                      profile={profile}
                      onProfileUpdated={setProfile}
                    />
                  )}
                  {activeTab === "voice" && (
                    <VoiceTab
                      key={profile.id}
                      profile={profile}
                      onProfileUpdated={setProfile}
                    />
                  )}
                </>
              ) : !isAdminOnlyTab ? (
                <div className="flex flex-col items-center justify-center py-20">
                  <p className="text-sm text-muted">{tr("No profile available")}</p>
                  <p className="mt-1 text-xs text-muted/60">
                    {tr("Create a profile on the server to get started")}</p>
                </div>
              ) : null}
            </div>
          </main>
        </div>
      )}
      <footer
        aria-label={tr("应用版本")}
        className="flex shrink-0 flex-wrap items-center justify-center gap-x-4 gap-y-1 border-t border-border px-4 py-3 text-xs text-muted"
      >
        <span>
          {tr("当前版本") + " "}<span className="font-medium text-text-strong">{import.meta.env.VITE_APP_VERSION ? `v${import.meta.env.VITE_APP_VERSION}` : tr("开发版")}</span>
        </span>
        {import.meta.env.VITE_BUILD_REVISION && (
          <span>{tr("构建") + " "}{import.meta.env.VITE_BUILD_REVISION.replace("（本地修改）", tr("（本地修改）"))}</span>
        )}
      </footer>
    </div>
  );
}
