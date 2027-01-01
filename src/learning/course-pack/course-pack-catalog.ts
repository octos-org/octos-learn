import { tr } from "@/i18n";
import { OLL_PLAYER_EXECUTION_VERSION } from "octos-lesson-language";

export interface VoiceTrack {
  manifestUrl: string;
  manifestSha256: string;
}

export type GradeStage = "primary" | "middle" | "high" | "general";
export type CurriculumSubject = "math" | "physics" | "chemistry" | "science" | "english" | "general";

export interface CoursePackCatalogEntry {
  packId: string;
  version: string;
  title: string;
  description: string;
  locale: string;
  // Older manifests use open subject identifiers such as mathematics and earth-space.
  subject?: CurriculumSubject;
  legacySubject?: string;
  defaultTeacher?: "alan";
  voiceTracks?: Partial<Record<"doudou" | "sufei", VoiceTrack>>;
  gradeStage?: GradeStage;
  gradeLabel?: string;
  topicCategory?: string;
  topics?: string[];
  featured?: boolean;
  hasInteractiveWidget?: boolean;
  durationMinutes?: number;
  grade: string;
  durationSeconds: number;
  minimumPlayerVersion: string;
  archiveSha256: string;
  archiveBytes: number;
  recommended: boolean;
  archiveUrl: string;
  manifestUrl: string;
  thumbnailUrl: string;
  capabilities: {
    offlinePlayback: boolean;
    offlineNarration: boolean;
    interactiveWhiteboard: boolean;
    liveAi: "none" | "optional" | "required";
    asr?: "none" | "optional" | "required";
    camera?: "none" | "optional" | "required";
  };
}

export const gradeNames = ["一年级", "二年级", "三年级", "四年级", "五年级", "六年级", "七年级", "八年级", "九年级", "高一", "高二", "高三"];

export function gradeOf(pack: CoursePackCatalogEntry) {
  const match = /^grade-([1-9]|1[0-2])$/u.exec(pack.grade.trim());
  return match ? Number(match[1]) : gradeNames.indexOf(pack.gradeLabel ?? pack.grade) + 1;
}

export function gradeLabel(pack: CoursePackCatalogEntry): string | undefined {
  const label = pack.gradeLabel?.trim() || gradeNames[gradeOf(pack) - 1];
  if (label) return tr(label);
  if (pack.grade === "college-calculus") return tr("大学微积分");
}

export interface CoursePackCatalog {
  schemaVersion: 1;
  generatedAt: string;
  packs: CoursePackCatalogEntry[];
}

const PACK_ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u;
const VERSION = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-[0-9A-Za-z.-]+)?$/u;
const DIGEST = /^[a-f0-9]{64}$/u;
export function isVoiceDigest(value: unknown): value is string {
  return typeof value === "string" && DIGEST.test(value);
}

const CATALOG_CACHE_KEY = "octos:course-pack-catalog:v1";
// This is the executable protocol level, independent of the app's release label.
const PLAYER_VERSION = OLL_PLAYER_EXECUTION_VERSION;
export const EMBEDDED_COURSE_PACK_ROOT = `${import.meta.env.BASE_URL}course-packs/embedded`;

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function safeThumbnailUrl(url: unknown, base: string): url is string {
  if (typeof url !== "string" || !url.startsWith(`${base}/files/`)
    || url.includes("?") || url.includes("#")) return false;
  try {
    const suffix = decodeURIComponent(url.slice(`${base}/files/`.length));
    return suffix.length > 0 && suffix.length <= 512
      && !suffix.includes("\\")
      && Array.from(suffix).every((character) => character.charCodeAt(0) >= 32)
      && suffix.split("/").every((part) => part !== "" && part !== "." && part !== "..");
  } catch {
    return false;
  }
}

function parseEntry(value: unknown): CoursePackCatalogEntry {
  const entry = record(value);
  const capability = record(entry?.capabilities);
  if (!entry || !capability || typeof entry.packId !== "string"
    || !PACK_ID.test(entry.packId) || typeof entry.version !== "string"
    || !VERSION.test(entry.version) || typeof entry.archiveSha256 !== "string"
    || !DIGEST.test(entry.archiveSha256)) {
    throw new Error(tr("课程目录中存在无效的课程身份"));
  }
  const base = `/api/learn/course-packs/${entry.packId}/${entry.version}`;
  if (entry.defaultTeacher !== undefined && entry.defaultTeacher !== "alan") {
    throw new Error(tr("课程目录中存在无效的课程元数据"));
  }
  let voiceTracks: CoursePackCatalogEntry["voiceTracks"];
  if (entry.voiceTracks !== undefined) {
    const tracks = record(entry.voiceTracks);
    const embedded = `/course-packs/embedded/${entry.packId}/${entry.version}`;
    if (!tracks) throw new Error(tr("课程目录中存在无效的课程元数据"));
    const verified: CoursePackCatalogEntry["voiceTracks"] = {};
    for (const [id, value] of Object.entries(tracks)) {
      const track = record(value);
      const path = `/voices/${id}/manifest.json`;
      if ((id !== "doudou" && id !== "sufei") || !track
        || (track.manifestUrl !== base + path && track.manifestUrl !== embedded + path)) {
        throw new Error(tr("课程目录中存在无效的课程元数据"));
      }
      // An unpinned alternate must not prevent playback of the pinned archive.
      if (isVoiceDigest(track.manifestSha256)) {
        verified[id] = { manifestUrl: track.manifestUrl, manifestSha256: track.manifestSha256 };
      }
    }
    voiceTracks = verified;
  }
  if (entry.archiveUrl !== `${base}/archive.ocpack`
    || entry.manifestUrl !== `${base}/manifest.json`
    || !safeThumbnailUrl(entry.thumbnailUrl, base)
    || ["title", "description", "locale", "grade", "minimumPlayerVersion"]
      .some((field) => typeof entry[field] !== "string" || !entry[field])
    || (entry.subject !== undefined && typeof entry.subject !== "string")
    || ["gradeLabel", "topicCategory"].some(key => entry[key] !== undefined
      && (typeof entry[key] !== "string" || !entry[key].trim()))
    || (entry.gradeStage !== undefined && (typeof entry.gradeStage !== "string" || !["primary", "middle", "high", "general"].includes(entry.gradeStage)))
    || (entry.topics !== undefined && (!Array.isArray(entry.topics) || entry.topics.some(topic => typeof topic !== "string")))
    || (entry.featured !== undefined && typeof entry.featured !== "boolean")
    || (entry.hasInteractiveWidget !== undefined && typeof entry.hasInteractiveWidget !== "boolean")
    || (entry.durationMinutes !== undefined && (typeof entry.durationMinutes !== "number" || !Number.isFinite(entry.durationMinutes) || entry.durationMinutes <= 0))
    || typeof entry.durationSeconds !== "number" || entry.durationSeconds < 0
    || typeof entry.archiveBytes !== "number" || entry.archiveBytes < 0
    || typeof entry.recommended !== "boolean"
    || typeof capability.offlinePlayback !== "boolean"
    || typeof capability.offlineNarration !== "boolean"
    || typeof capability.interactiveWhiteboard !== "boolean"
    || !["none", "optional", "required"].includes(String(capability.liveAi))) {
    throw new Error(tr("课程目录中存在无效的课程元数据"));
  }
  const parsed = entry as unknown as CoursePackCatalogEntry;
  const raw = typeof entry.legacySubject === "string" ? entry.legacySubject : entry.subject;
  const subject = normalizeSubject(raw);
  return { ...parsed, ...(voiceTracks && { voiceTracks }), subject, ...(typeof raw === "string" && raw !== subject && { legacySubject: raw }) };
}

export function normalizeSubject(raw: unknown): CurriculumSubject {
  switch (raw) {
    case "mathematics": return "math";
    case "biology": case "earth-space": return "science";
    case "math": case "physics": case "chemistry": case "science": case "english": case "general":
      return raw;
    default: return "general";
  }
}

export function parseCoursePackCatalog(value: unknown): CoursePackCatalog {
  const data = record(value);
  if (!data || data.schemaVersion !== 1 || typeof data.generatedAt !== "string"
    || !Array.isArray(data.packs)) {
    throw new Error(tr("课程目录格式无效"));
  }
  const packs = data.packs.map(parseEntry);
  const identities = new Set<string>();
  for (const pack of packs) {
    const identity = `${pack.packId}@${pack.version}`;
    if (identities.has(identity)) throw new Error(tr("课程目录包含重复版本"));
    identities.add(identity);
  }
  return { schemaVersion: 1, generatedAt: data.generatedAt, packs };
}

export async function fetchCoursePackCatalog(signal?: AbortSignal): Promise<CoursePackCatalog> {
  const response = await fetch("/api/learn/course-packs", {
    signal,
    cache: "no-store",
  });
  if (!response.ok) throw new Error(tr("课程目录暂不可用（HTTP {{v0}}）", { v0: response.status }));
  return parseCoursePackCatalog(await response.json());
}

export function embeddedCoursePackArchiveUrl(
  packId: string,
  version: string,
): string {
  if (!isCoursePackIdentity(packId, version)) {
    throw new Error(tr("课程包身份无效"));
  }
  return `${EMBEDDED_COURSE_PACK_ROOT}/${encodeURIComponent(packId)}`
    + `/${encodeURIComponent(version)}/archive.ocpack`;
}

export async function fetchEmbeddedCoursePackCatalog(
  signal?: AbortSignal,
): Promise<CoursePackCatalog> {
  const response = await fetch(`${EMBEDDED_COURSE_PACK_ROOT}/catalog.json`, {
    signal,
    cache: "no-store",
  });
  if (!response.ok) throw new Error(tr("内置课程目录不可用（HTTP {{v0}}）", { v0: response.status }));
  const catalog = parseCoursePackCatalog(await response.json());
  return {
    ...catalog,
    packs: catalog.packs.map((entry) => {
      const thumbnailPath = entry.thumbnailUrl.slice(
        entry.thumbnailUrl.indexOf("/files/") + "/files/".length,
      );
      return {
        ...entry,
        thumbnailUrl: `${EMBEDDED_COURSE_PACK_ROOT}/${encodeURIComponent(entry.packId)}`
          + `/${encodeURIComponent(entry.version)}/files/${thumbnailPath}`,
      };
    }),
  };
}

let cachedEmbeddedCatalog: CoursePackCatalog | null = null;
let cachedEmbeddedCatalogPromise: Promise<CoursePackCatalog | null> | null = null;

export function resetEmbeddedCoursePackCatalogCache(): void {
  cachedEmbeddedCatalog = null;
  cachedEmbeddedCatalogPromise = null;
}

export function getCachedEmbeddedCatalog(): CoursePackCatalog | null {
  return cachedEmbeddedCatalog;
}

export async function getEmbeddedCoursePackCatalog(
  signal?: AbortSignal,
): Promise<CoursePackCatalog | null> {
  if (cachedEmbeddedCatalog) return cachedEmbeddedCatalog;
  if (cachedEmbeddedCatalogPromise) return cachedEmbeddedCatalogPromise;
  // A shared lookup must survive the first caller unmounting (including StrictMode).
  if (signal?.aborted) return null;
  const lookup = fetchEmbeddedCoursePackCatalog()
    .then((catalog) => {
      if (cachedEmbeddedCatalogPromise === lookup) cachedEmbeddedCatalog = catalog;
      return catalog;
    })
    .catch(() => {
      if (cachedEmbeddedCatalogPromise === lookup) cachedEmbeddedCatalogPromise = null;
      return null;
    });
  cachedEmbeddedCatalogPromise = lookup;
  return lookup;
}

export function isKnownEmbeddedCourse(packId: string, version?: string): boolean {
  if (!cachedEmbeddedCatalog) return false;
  return cachedEmbeddedCatalog.packs.some(
    (entry) => entry.packId === packId && (!version || entry.version === version),
  );
}

export async function findEmbeddedCoursePackEntry(
  packId: string,
  version?: string,
  signal?: AbortSignal,
): Promise<CoursePackCatalogEntry | null> {
  const catalog = await getEmbeddedCoursePackCatalog(signal);
  if (!catalog) return null;
  const matches = catalog.packs.filter(
    (entry) => entry.packId === packId && (!version || entry.version === version),
  );
  if (matches.length === 0) return null;
  if (matches.length === 1) return matches[0]!;
  matches.sort((a, b) => compareCoursePackVersions(b.version, a.version));
  return matches[0] ?? null;
}


export function saveCoursePackCatalog(catalog: CoursePackCatalog): void {
  try {
    localStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify(catalog));
  } catch {
    // Storage is an optional degraded-state aid, never a playback authority.
  }
}

export function loadSavedCoursePackCatalog(): CoursePackCatalog | null {
  try {
    const raw = localStorage.getItem(CATALOG_CACHE_KEY);
    return raw ? parseCoursePackCatalog(JSON.parse(raw) as unknown) : null;
  } catch {
    return null;
  }
}

export function isCoursePackIdentity(packId: string, version: string): boolean {
  return PACK_ID.test(packId) && VERSION.test(version);
}

export function supportsCoursePackPlayer(minimumVersion: string): boolean {
  if (!VERSION.test(minimumVersion)) return false;
  const player = PLAYER_VERSION.split(".").map(Number);
  const required = minimumVersion.split(/[.-]/u).slice(0, 3).map(Number);
  for (let index = 0; index < 3; index += 1) {
    if (player[index]! > required[index]!) return true;
    if (player[index]! < required[index]!) return false;
  }
  return true;
}

export function hasGuestPreviewCapabilities(capabilities: CoursePackCatalogEntry["capabilities"]): boolean {
  return capabilities.offlinePlayback === true
    && capabilities.offlineNarration === true
    && capabilities.liveAi === "none";
}

/** Public releases can be previewed without an account only as self-contained lessons. */
export function supportsGuestPreview(release: CoursePackCatalogEntry): boolean {
  return release.recommended && hasGuestPreviewCapabilities(release.capabilities)
    && supportsCoursePackPlayer(release.minimumPlayerVersion);
}

export function compareCoursePackVersions(a: string, b: string): number {
  const parse = (v: string) => {
    const match = v.match(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?$/u);
    if (!match) return { major: 0, minor: 0, patch: 0, prerelease: null };
    return {
      major: parseInt(match[1]!, 10),
      minor: parseInt(match[2]!, 10),
      patch: parseInt(match[3]!, 10),
      prerelease: match[4] ?? null,
    };
  };
  const pa = parse(a);
  const pb = parse(b);
  if (pa.major !== pb.major) return pa.major - pb.major;
  if (pa.minor !== pb.minor) return pa.minor - pb.minor;
  if (pa.patch !== pb.patch) return pa.patch - pb.patch;
  if (pa.prerelease !== null && pb.prerelease === null) return -1;
  if (pa.prerelease === null && pb.prerelease !== null) return 1;
  if (pa.prerelease !== null && pb.prerelease !== null) {
    const left = pa.prerelease.split(".");
    const right = pb.prerelease.split(".");
    for (let i = 0; i < Math.min(left.length, right.length); i++) {
      const x = left[i]!, y = right[i]!;
      if (x === y) continue;
      const xNumeric = /^\d+$/u.test(x), yNumeric = /^\d+$/u.test(y);
      if (xNumeric !== yNumeric) return xNumeric ? -1 : 1;
      // SemVer numeric identifiers have no leading zeroes and no size limit.
      if (xNumeric && x.length !== y.length) return x.length - y.length;
      return x < y ? -1 : 1;
    }
    return left.length - right.length;
  }
  return 0;
}

export function selectLatestCoursePacks(
  packs: readonly CoursePackCatalogEntry[],
  options?: {
    isEmbedded?: (entry: CoursePackCatalogEntry) => boolean;
  },
): CoursePackCatalogEntry[] {
  const latestByPackId = new Map<string, CoursePackCatalogEntry>();
  for (const pack of packs) {
    const existing = latestByPackId.get(pack.packId);
    if (!existing) {
      latestByPackId.set(pack.packId, pack);
      continue;
    }
    const cmp = compareCoursePackVersions(pack.version, existing.version);
    if (cmp > 0) {
      latestByPackId.set(pack.packId, pack);
    } else if (cmp === 0) {
      const packEmbedded = options?.isEmbedded?.(pack);
      const existingEmbedded = options?.isEmbedded?.(existing);
      if (packEmbedded && !existingEmbedded) {
        latestByPackId.set(pack.packId, pack);
      }
    }
  }
  return Array.from(latestByPackId.values());
}

// A successful publication controls withdrawals. Prefer embedded copies on a version tie.
export function mergePublishedCoursePacks(published: CoursePackCatalogEntry[], embedded: CoursePackCatalogEntry[]) {
  const publishedIds = new Set(selectLatestCoursePacks(published)
    .filter(pack => pack.recommended).map(pack => pack.packId));
  const packs = selectLatestCoursePacks([
    ...embedded.filter(pack => publishedIds.has(pack.packId)), ...published,
  ]);
  return { packs, publishedIds };
}

export function courseLink(pack: Pick<CoursePackCatalogEntry, "packId" | "version">) {
  return `/course/${pack.packId}?version=${pack.version}`;
}
