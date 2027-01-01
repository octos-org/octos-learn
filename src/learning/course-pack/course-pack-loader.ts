import { isAndroidRuntime } from "../oll/board-chrome-insets";
import { getTeacher, type TeacherDefinition } from "../teachers/teachers";
import { tr } from "@/i18n";
import {
  coursePackFileBlob,
  loadCoursePackArchive,
  type LoadedCoursePack,
} from "octos-course-library/browser";
import type { AuthoringLesson, CanonicalEvent } from "octos-lesson-language";
import { assertOllMaterializationParity } from "../oll/oll-materialization";
import {
  type CoursePackCatalogEntry,
  type VoiceTrack,
  EMBEDDED_COURSE_PACK_ROOT,
  embeddedCoursePackArchiveUrl,
  fetchCoursePackCatalog,
  getEmbeddedCoursePackCatalog,
  hasGuestPreviewCapabilities,
  isCoursePackIdentity,
  isVoiceDigest,
  supportsCoursePackPlayer,
  supportsGuestPreview,
} from "./course-pack-catalog";
import {
  deleteStoredCoursePack,
  readStoredCoursePack,
  writeStoredCoursePack,
} from "./course-pack-store";

export type BuiltinCoursePackId = "contract-smoke";

const BUILTIN_COURSE_PACKS: Record<BuiltinCoursePackId, {
  filename: string;
  version: string;
}> = {
  "contract-smoke": {
    filename: "contract-smoke-0.0.2.ocpack",
    version: "0.0.2",
  },
};

export interface CoursePackPlaybackSource extends Pick<CoursePackCatalogEntry, "defaultTeacher" | "voiceTracks"> {
  id: string;
  pack: LoadedCoursePack;
  /** Present for packs that carry their reviewed Authoring source. These
   * events were rebuilt and checked through the same boundary as live lessons. */
  playbackEvents?: CanonicalEvent[];
  courseRegion?: PortableCourseRegion;
  /** Present and true when this course was resolved from an APK/app embedded archive. */
  isEmbedded?: boolean;
}

export interface PortableCourseRegion {
  x: number;
  y: number;
  reservedWidth: number;
}

const AUTHORING_LESSON_PATH = "course.authoring.json";

export function resolveCoursePackPlaybackEvents(
  pack: LoadedCoursePack,
): CanonicalEvent[] | undefined {
  const descriptor = pack.manifest.files?.find(
    (file) => file.path === AUTHORING_LESSON_PATH,
  );
  if (!descriptor) return undefined;
  const bytes = pack.files?.get(AUTHORING_LESSON_PATH);
  if (!bytes) throw new Error("CoursePack is missing its declared Authoring lesson");
  let authoring: AuthoringLesson;
  try {
    authoring = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(bytes),
    ) as AuthoringLesson;
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "invalid JSON";
    throw new Error(`CoursePack Authoring lesson is invalid: ${message}`);
  }
  return assertOllMaterializationParity(authoring, pack.events);
}

export function resolveCoursePackRegion(
  pack: LoadedCoursePack,
): PortableCourseRegion | undefined {
  const declarations = pack.board?.items?.filter(
    (item) => item.kind === "playback.course-region",
  ) ?? [];
  if (declarations.length > 1) {
    throw new Error("CoursePack declares more than one course region");
  }
  const region = declarations[0];
  if (!region) return undefined;
  if (
    typeof region.x !== "number" || !Number.isFinite(region.x)
    || typeof region.y !== "number" || !Number.isFinite(region.y)
    || typeof region.reservedWidth !== "number"
    || !Number.isFinite(region.reservedWidth)
    || region.reservedWidth <= 0
  ) {
    throw new Error("CoursePack course region is invalid");
  }
  return {
    x: region.x,
    y: region.y,
    reservedWidth: region.reservedWidth,
  };
}

function playbackSource(id: string, pack: LoadedCoursePack): CoursePackPlaybackSource {
  const playbackEvents = resolveCoursePackPlaybackEvents(pack);
  const courseRegion = resolveCoursePackRegion(pack);
  return playbackEvents
    ? { id, pack, playbackEvents, courseRegion }
    : { id, pack, courseRegion };
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("The operation was aborted", "AbortError");
}

function validatePackIdentity(
  pack: LoadedCoursePack,
  id: string,
  version: string,
  expectedDigest?: string,
): void {
  if (!supportsCoursePackPlayer(pack.manifest.minimumPlayerVersion)) {
    throw new Error(tr("此课程需要更新版本的 Octos Learn"));
  }
  if (pack.manifest.packId !== id || pack.manifest.version !== version
    || (expectedDigest && pack.archiveSha256 !== expectedDigest)) {
    throw new Error(tr("课程包与锁定的版本或摘要不一致"));
  }
}

function withTracks(source: CoursePackPlaybackSource, entry?: CoursePackCatalogEntry) {
  return { ...source, defaultTeacher: entry?.defaultTeacher, voiceTracks: entry?.voiceTracks };
}

async function loadInstalledCoursePack(
  id: string,
  version: string,
  signal?: AbortSignal,
  expectedDigest?: string,
  readOnly = false,
): Promise<CoursePackPlaybackSource | null> {
  const stored = await readStoredCoursePack(id, version);
  throwIfAborted(signal);
  if (!stored || (expectedDigest && stored.archiveSha256 !== expectedDigest)) return null;
  try {
    const pack = await loadCoursePackArchive(stored.archive);
    throwIfAborted(signal);
    validatePackIdentity(pack, id, version, expectedDigest ?? stored.archiveSha256);
    return withTracks(playbackSource(id, pack), stored.catalogEntry);
  } catch (error) {
    throwIfAborted(signal);
    if (!readOnly) await deleteStoredCoursePack(id, version);
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    return null;
  }
}

export async function loadBuiltinCoursePack(
  id: BuiltinCoursePackId,
  signal?: AbortSignal,
): Promise<CoursePackPlaybackSource> {
  const descriptor = BUILTIN_COURSE_PACKS[id];
  const response = await fetch(
    `${import.meta.env.BASE_URL}course-packs/${descriptor.filename}`,
    { signal, cache: "no-store" },
  );
  if (!response.ok) {
    throw new Error(tr("课程包读取失败（HTTP {{v0}}）", { v0: response.status }));
  }
  const pack = await loadCoursePackArchive(await response.arrayBuffer());
  if (pack.manifest.packId !== id || pack.manifest.version !== descriptor.version) {
    throw new Error(tr("课程包身份与应用内锁定版本不一致"));
  }
  return playbackSource(id, pack);
}

export async function loadPublishedCoursePack(
  id: string,
  version: string,
  signal?: AbortSignal,
  expectedDigest?: string,
  guestPreview = false,
): Promise<CoursePackPlaybackSource> {
  if (!isCoursePackIdentity(id, version)) throw new Error(tr("课程包身份无效"));
  const catalog = await getEmbeddedCoursePackCatalog(signal);
  throwIfAborted(signal);
  const embedded = catalog?.packs.find(entry => entry.packId === id && entry.version === version);
  if (embedded && expectedDigest && embedded.archiveSha256 !== expectedDigest) {
    throw new Error(tr("课程实例锁定的版本与内置课程不一致"));
  }
  if (embedded && !supportsCoursePackPlayer(embedded.minimumPlayerVersion)) {
    throw new Error(tr("此课程需要更新版本的 Octos Learn"));
  }
  const packaged = embedded && (import.meta.env.MODE === "android" || isAndroidRuntime());
  const installable = !packaged && !guestPreview;
  if (installable) {
    const installed = await loadInstalledCoursePack(id, version, signal, embedded?.archiveSha256 ?? expectedDigest);
    if (installed) return embedded ? withTracks({ ...installed, isEmbedded: true }, embedded) : installed;
  }

  throwIfAborted(signal);
  const release = embedded ?? (await fetchCoursePackCatalog(signal)).packs.find(entry =>
    entry.packId === id && entry.version === version);
  throwIfAborted(signal);
  const hostedGuestPreview = guestPreview && !embedded;
  if (hostedGuestPreview && (!release || !supportsGuestPreview(release))) {
    throw new Error(tr("这节课暂时无法打开"));
  }
  if (!release) throw new Error(tr("此课程版本不在当前公开目录中"));
  if (expectedDigest && release.archiveSha256 !== expectedDigest) {
    throw new Error(tr("课程实例锁定的版本与当前公开课程不一致"));
  }
  if (!supportsCoursePackPlayer(release.minimumPlayerVersion)) {
    throw new Error(tr("此课程需要更新版本的 Octos Learn"));
  }
  const url = embedded ? embeddedCoursePackArchiveUrl(id, version) : release.archiveUrl;
  let archive: ArrayBuffer;
  try {
    const response = await fetch(url, { signal, cache: "no-store" });
    if (!response.ok) throw new Error(tr("课程包下载失败（HTTP {{v0}}）", { v0: response.status }));
    archive = await response.arrayBuffer();
  } catch (error) {
    throwIfAborted(signal);
    // Guest access still requires a reviewed catalog pin. Never install or evict on a preview.
    if (guestPreview && embedded && !packaged) {
      const installed = await loadInstalledCoursePack(id, version, signal, embedded.archiveSha256, true);
      if (installed) return withTracks({ ...installed, isEmbedded: true }, embedded);
    }
    throw error;
  }
  if (archive.byteLength !== release.archiveBytes) {
    throw new Error(embedded ? tr("内置课程包大小与目录不一致") : tr("课程包大小与公开目录不一致"));
  }
  const pack = await loadCoursePackArchive(archive);
  throwIfAborted(signal);
  validatePackIdentity(pack, id, version, release.archiveSha256);
  if (hostedGuestPreview && !hasGuestPreviewCapabilities(pack.manifest.capabilities)) {
    throw new Error(tr("这节课暂时无法打开"));
  }

  const source = withTracks(playbackSource(id, pack), release);
  if (embedded) source.isEmbedded = true;
  if (!installable) return source;

  // The store validates the original API-relative catalog URLs, not the
  // thumbnail URL rewritten for display in the embedded catalog.
  const catalogEntry = embedded ? {
    ...release,
    thumbnailUrl: release.thumbnailUrl.replace(EMBEDDED_COURSE_PACK_ROOT, "/api/learn/course-packs"),
  } : release;
  const now = Date.now();
  await writeStoredCoursePack({
    identity: `${id}@${version}`,
    packId: id,
    version,
    archiveSha256: release.archiveSha256,
    archiveBytes: archive.byteLength,
    minimumPlayerVersion: pack.manifest.minimumPlayerVersion,
    installedAt: now,
    lastOpenedAt: now,
    archive,
    thumbnail: coursePackFileBlob(pack, pack.manifest.thumbnail),
    catalogEntry,
  });
  return source;
}

export function loadCoursePack(
  id: string,
  version: string | undefined,
  signal?: AbortSignal,
  expectedDigest?: string,
  guestPreview = false,
): Promise<CoursePackPlaybackSource> {
  if (id === "contract-smoke" && !version) {
    return loadBuiltinCoursePack(id, signal);
  }
  if (!version) return Promise.reject(new Error(tr("课程包链接缺少版本")));
  return loadPublishedCoursePack(id, version, signal, expectedDigest, guestPreview);
}

/** Controls speed selection and signed-in TTS fallback. Guests resolve each beat independently. */
export function hasCompleteCoursePackNarration(source: CoursePackPlaybackSource): boolean {
  const { pack, playbackEvents = pack.events } = source;
  const { segments } = pack.manifest.narration;
  if (!pack.manifest.capabilities?.offlineNarration || !segments.length) return false;
  const recordings = new Set(segments.filter(segment => pack.files.get(segment.file)?.byteLength)
    .map(segment => segment.beatId));
  return playbackEvents.every(event => event.step?.beats.every(beat =>
    !beat.narration?.text.trim() || recordings.has(beat.id)) ?? true);
}

export function coursePackNarrationBlob(
  source: CoursePackPlaybackSource,
  beatId: string,
): Blob | null {
  const segment = source.pack.manifest.narration.segments.find(
    (candidate) => candidate.beatId === beatId,
  );
  const audio = segment && coursePackFileBlob(source.pack, segment.file);
  return audio?.size ? audio : null;
}

export function parseBuiltinCoursePackId(
  value: string | null,
): BuiltinCoursePackId | undefined {
  return value === "contract-smoke" ? value : undefined;
}

export function parseCoursePackId(value: string | null): string | undefined {
  return value && /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u.test(value)
    ? value
    : undefined;
}

type TeacherId = TeacherDefinition["id"];
interface VoiceSegment {
  beatId: string;
  textSha256: string;
  file: string;
  durationMs: number;
  bytes: number;
  sha256: string;
}

const voiceManifests = new Map<string, Map<string, VoiceSegment>>();

async function readVerifiedBytes(url: string, signal: AbortSignal, digest: string, size?: number, cache?: RequestCache) {
  const response = await fetch(url, { signal, redirect: "error", cache });
  if (!response.ok) throw new Error("Recording unavailable");
  const bytes = await response.arrayBuffer();
  if (!bytes.byteLength || (size !== undefined && bytes.byteLength !== size)) throw new Error("Invalid recording size");
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  if (Array.from(hash, byte => byte.toString(16).padStart(2, "0")).join("") !== digest) {
    throw new Error("Recording digest mismatch");
  }
  throwIfAborted(signal);
  return bytes;
}

async function verifiedBytes(url: string, signal: AbortSignal, digest: string, size?: number) {
  try {
    return await readVerifiedBytes(url, signal, digest, size);
  } catch {
    // Some older installs have immutable responses under the same versioned
    // URL. Retry once from the origin and require the very same pinned digest.
    throwIfAborted(signal);
    return readVerifiedBytes(url, signal, digest, size, "reload");
  }
}

async function voiceManifest(pack: LoadedCoursePack, teacherId: TeacherId, track: VoiceTrack,
  url: string, signal: AbortSignal) {
  const key = [pack.archiveSha256, teacherId, url, track.manifestSha256].join(":");
  const cached = voiceManifests.get(key);
  if (cached) return cached;
  const data = await verifiedBytes(url, signal, track.manifestSha256);
  const manifest = JSON.parse(new TextDecoder().decode(data));
  const expected = pack.manifest.narration.segments;
  if (manifest.schemaVersion !== 1 || manifest.teacherId !== teacherId
    || manifest.voiceId !== getTeacher(teacherId).voices["seed-tts-2.0"]?.id
    || !Array.isArray(manifest.segments) || manifest.segments.length !== expected.length) {
    throw new Error("Unexpected voice manifest");
  }
  const segments = new Map<string, VoiceSegment>();
  for (const [index, beat] of expected.entries()) {
    const segment: VoiceSegment = manifest.segments[index];
    if (segment.beatId !== beat.beatId || segment.textSha256 !== beat.textSha256
      || !isVoiceDigest(segment.sha256)
      || segment.file !== `segments/${index + 1}.mp3`
      || !Number.isSafeInteger(segment.durationMs) || segment.durationMs <= 0
      || !Number.isSafeInteger(segment.bytes) || segment.bytes <= 0) {
      throw new Error("Unexpected voice segment");
    }
    segments.set(segment.beatId, segment);
  }
  // Only successful lookups are shared. A cancelled caller cannot poison a later replay.
  throwIfAborted(signal);
  voiceManifests.set(key, segments);
  return segments;
}

export function alternateVoice(source: CoursePackPlaybackSource, teacherId: TeacherId) {
  const track = teacherId === "alan" ? undefined : source.voiceTracks?.[teacherId];
  return track && isVoiceDigest(track.manifestSha256) ? track : undefined;
}

/** Resolve the bytes and timing together. Archive-only packs retain their own
 * voice. Once a teacher has a track, a missing beat must never switch voices. */
export async function coursePackRecording(source: CoursePackPlaybackSource, teacherId: TeacherId,
  beatId: string, signal: AbortSignal) {
  throwIfAborted(signal);
  const beat = source.pack.manifest.narration.segments.find(segment => segment.beatId === beatId);
  if (!beat) return null;
  const track = alternateVoice(source, teacherId);
  if (track) {
    let durationMs = beat.durationMs;
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal.addEventListener("abort", abort, { once: true });
    const timeout = setTimeout(abort, 6000);
    try {
      const url = track.manifestUrl.replace(/^\/course-packs\/embedded\//u, EMBEDDED_COURSE_PACK_ROOT + "/");
      const manifest = await voiceManifest(source.pack, teacherId, track, url, controller.signal);
      const segment = manifest.get(beatId);
      if (segment) {
        durationMs = segment.durationMs;
        const bytes = await verifiedBytes(url.replace(/manifest\.json$/u, segment.file), controller.signal,
          segment.sha256, segment.bytes);
        throwIfAborted(signal);
        return { audio: new Blob([bytes], { type: "audio/mpeg" }), durationMs: segment.durationMs, teacherId };
      }
    } catch {
      throwIfAborted(signal);
    } finally {
      clearTimeout(timeout);
      signal.removeEventListener("abort", abort);
    }
    return { audio: null, durationMs, teacherId };
  }
  return { audio: coursePackNarrationBlob(source, beatId), durationMs: beat.durationMs, teacherId: source.defaultTeacher };
}
