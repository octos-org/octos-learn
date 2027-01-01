/**
 * Autoplay-safe audio playback for the voice assistant.
 *
 * `HTMLAudioElement.play()` invoked from a network callback — seconds after
 * the last user gesture — is blocked by the browser autoplay policy
 * (NotAllowedError), especially on Safari. The voice reply audio arrives tens
 * of seconds after the user entered voice mode, so it always hit that wall.
 *
 * Instead we route playback through a single Web Audio `AudioContext` that we
 * `resume()` during the user's ENTRY gesture (`unlockAudio`). Once unlocked,
 * the context plays decoded buffers at any later time with no per-play gesture
 * required. Speed-adjustable recordings instead reuse a pitch-preserving
 * media element, unlocked by playing the blocked clip inside a gesture.
 */

let ctx: AudioContext | null = null;
let current: AudioBufferSourceNode | null = null;
// Safari grants autoplay to an element. Keep that element, but give each
// recording its own lifetime so old clocks and callbacks cannot affect a new clip.
let recordingMedia: HTMLAudioElement | null = null;
let stopCurrentMedia: (() => void) | null = null;
// Completion callback for `current`, kept alongside it so `stopAudio` can
// fire it on interrupt. `playOne` (use-voice-conversation.ts) awaits this
// callback; orphaning it wedges the reply drain loop's `playingRef` latch
// and permanently silences every later reply.
let currentOnEnded: (() => void) | null = null;
// A clip asked to start at or past its end ends on the next turn: `stopAudio` ends it at once (its `onEnded`, once),
// an abort of its request drops it.
let pendingEnd: { timer: ReturnType<typeof setTimeout>; onEnded: () => void; signal?: AbortSignal; onAbort: () => void } | null = null;

function endSoon(onEnded: () => void, signal?: AbortSignal): void {
  const entry = {
    onEnded, signal,
    onAbort: () => { if (pendingEnd !== entry) return; clearTimeout(entry.timer); pendingEnd = null; },
    timer: setTimeout(() => {
      if (pendingEnd !== entry) return;
      pendingEnd = null;
      signal?.removeEventListener("abort", entry.onAbort);
      onEnded();
    }, 0),
  };
  pendingEnd = entry;
  signal?.addEventListener("abort", entry.onAbort, { once: true });
}

/** Media time is unavailable after this clip ends, stops or is replaced. */
export interface AudioPlaybackClock {
  setRate?(rate: number): void;
  read(): { positionMs: number; durationMs: number } | null;
}
/** Where a clip should start, and where it actually started (milliseconds). A clip that cannot start there starts
 * at 0 and says so; one asked to start at or past its end says where it was asked, and ends at once. */
export interface AudioStart {
  offsetMs: number;
  /** Recorded lessons can change speed even when starting at 1×. They need a pitch-preserving decoder. */
  playbackRate?: number;
  /** True only while the browser requires a gesture to start this clip. */
  onGestureWait?: (waiting: boolean) => void;
  onStarted?: (actualOffsetMs: number) => void;
}

/** How long a media element may take to load metadata or seek before the clip starts from 0 instead. */
export const MEDIA_SEEK_TIMEOUT_MS = 1500;

function reportStart(start: AudioStart | undefined, actualOffsetMs: number): void {
  try { start?.onStarted?.(actualOffsetMs); } catch { /* A view observer must never fail audio playback. */ }
}

function mediaEvent(media: HTMLAudioElement, name: "loadedmetadata" | "seeked", ...signals: AbortSignal[]): Promise<boolean> {
  return new Promise((resolve) => {
    const done = (ok: boolean) => {
      clearTimeout(timer);
      media.removeEventListener(name, onEvent);
      media.removeEventListener("error", onError);
      for (const signal of signals) signal.removeEventListener("abort", onAbort);
      resolve(ok);
    };
    const onEvent = () => done(true);
    const onError = () => done(false);
    const onAbort = () => done(false);
    if (signals.some((signal) => signal.aborted)) { resolve(false); return; }
    const timer = setTimeout(() => done(false), MEDIA_SEEK_TIMEOUT_MS);
    media.addEventListener(name, onEvent);
    media.addEventListener("error", onError);
    for (const signal of signals) signal.addEventListener("abort", onAbort);
  });
}

/**
 * Before audible playback, the element's metadata must say how long the clip is and that the offset can be
 * reached; then it seeks there. Anything else (no metadata in time, no seekable range, a failed or cancelled seek)
 * starts the clip from 0. Returns where it starts, or null when the clip should not play (at or past its end, aborted).
 */
async function seekMedia(media: HTMLAudioElement, offsetMs: number, signal: AbortSignal): Promise<number | null> {
  if (media.readyState < 1 && !(await mediaEvent(media, "loadedmetadata", signal))) return signal.aborted ? null : 0;
  if (signal?.aborted) return null;
  const durationMs = media.duration * 1000;
  if (Number.isFinite(durationMs) && durationMs > 0 && offsetMs >= durationMs) return null;
  const seconds = offsetMs / 1000;
  const seekable = media.seekable;
  let reachable = false;
  try {
    for (let index = 0; index < (seekable?.length ?? 0); index += 1) {
      if (seekable.start(index) <= seconds && seconds <= seekable.end(index)) reachable = true;
    }
  } catch { reachable = false; }
  if (!Number.isFinite(durationMs) || durationMs <= 0 || !reachable) return 0;
  // A seek that cannot be asked for stops waiting for it at once.
  const refused = new AbortController();
  const seeked = mediaEvent(media, "seeked", signal, refused.signal);
  try { media.currentTime = seconds; } catch { refused.abort(); await seeked; return 0; }
  if (!(await seeked)) {
    if (signal?.aborted) return null;
    try { media.currentTime = 0; } catch { /* starts where it is */ }
    return 0;
  }
  if (Math.abs(media.currentTime - seconds) < 0.25) return media.currentTime * 1000;
  // Landed elsewhere: the clip starts from 0, where it says it starts.
  try { media.currentTime = 0; } catch { /* starts where it is */ }
  return 0;
}

function publishClock(callback: ((clock: AudioPlaybackClock) => void) | undefined, clock: AudioPlaybackClock): void {
  // A view observer must never fail otherwise valid audio playback.
  try { callback?.(clock); } catch { /* Audio owns its lifecycle independently. */ }
}

function shouldUseAndroidMediaPipeline(): boolean {
  return document.documentElement.dataset.runtimePlatform === "android";
}

function preserveRecordingPitch(media: HTMLAudioElement & { webkitPreservesPitch?: boolean }): boolean {
  if (typeof media.preservesPitch === "boolean") media.preservesPitch = true;
  if (typeof media.webkitPreservesPitch === "boolean") media.webkitPreservesPitch = true;
  return media.preservesPitch === true || media.webkitPreservesPitch === true;
}

/** A native-only WebView must keep both the lesson and its recording at 1×.
 * Probe a detached element before offering any of the speed choices. */
export function supportsRecordedPlaybackRates(rates: readonly number[]): boolean {
  try {
    const media = new Audio();
    if (typeof media.playbackRate !== "number" || !preserveRecordingPitch(media)) return false;
    return rates.every(rate => {
      media.defaultPlaybackRate = rate;
      media.playbackRate = rate;
      return Math.abs(media.playbackRate - rate) < 0.0001;
    });
  } catch {
    return false;
  }
}

// An autoplaying deep link can reach its first beat before the browser has
// received a gesture. Keep the stage waiting, just as a suspended AudioContext
// does. A pause, jump or replacement must never start this clip later.
async function playMedia(media: HTMLAudioElement, signal: AbortSignal, onGestureWait?: AudioStart["onGestureWait"]): Promise<void> {
  if (signal.aborted) return;
  try {
    await media.play();
  } catch (error) {
    // Sticky page activation says nothing about permission for this element.
    if (signal.aborted) return;
    if ((error as { name?: string } | null)?.name !== "NotAllowedError") throw error;
    await new Promise<void>((resolve) => {
      const cleanup = () => {
        document.removeEventListener("click", resume, true);
        document.removeEventListener("keydown", resume, true);
        signal.removeEventListener("abort", cancel);
        onGestureWait?.(false);
      };
      const cancel = () => { cleanup(); resolve(); };
      const resume = () => {
        cleanup();
        // Retry inside the gesture. A second denial must wait again, too.
        resolve(playMedia(media, signal, onGestureWait));
      };
      document.addEventListener("click", resume, true);
      document.addEventListener("keydown", resume, true);
      signal.addEventListener("abort", cancel, { once: true });
      onGestureWait?.(true);
    });
  }
}

async function playWithMediaPipeline(
  blob: Blob,
  onEnded: () => void,
  signal?: AbortSignal,
  onClock?: (clock: AudioPlaybackClock) => void,
  start?: AudioStart,
): Promise<boolean> {
  if (signal?.aborted) return false;
  stopAudio();
  const media = start?.playbackRate === undefined ? new Audio() : (recordingMedia ??= new Audio());
  media.preload = "auto";
  const setRate = (rate: number) => {
    if (!(rate >= .5 && rate <= 2)) return;
    preserveRecordingPitch(media);
    media.defaultPlaybackRate = rate;
    media.playbackRate = rate;
  };
  const url = URL.createObjectURL(blob);
  const cancel = new AbortController();
  let started = false;
  const release = (invokeEnded: boolean) => {
    if (cancel.signal.aborted) return;
    stopCurrentMedia = null;
    signal?.removeEventListener("abort", onAbort);
    media.onended = null;
    media.onerror = null;
    cancel.abort();
    try {
      media.pause();
      media.removeAttribute("src");
      // Cancel pending media events and reset the playhead before reusing it.
      media.load();
    } catch {
      // A detached decoder may already have stopped.
    } finally {
      URL.revokeObjectURL(url);
    }
    if (invokeEnded) onEnded();
  };
  const onAbort = () => release(started);
  const finish = () => release(true);
  stopCurrentMedia = finish;
  signal?.addEventListener("abort", onAbort, { once: true });

  let actualOffsetMs = 0;
  try {
    media.src = url;
    if (start?.playbackRate !== undefined) setRate(start.playbackRate);
    if (start && start.offsetMs > 0) {
      const reached = await seekMedia(media, start.offsetMs, cancel.signal);
      if (cancel.signal.aborted) return false;
      if (reached === null) {
        // Asked to start at or past its end: nothing is left to say.
        release(false);
        reportStart(start, start.offsetMs);
        endSoon(onEnded, signal);
        return true;
      }
      actualOffsetMs = reached;
    }
    // Android's native media pipeline can decode the response incrementally.
    // This avoids Blob.arrayBuffer() + decodeAudioData(), both expensive (and
    // the former absent) on Chromium-era Android 8 System WebViews.
    media.onended = finish;
    await playMedia(media, cancel.signal, start?.onGestureWait);
    if (cancel.signal.aborted) return false;
    if (start?.playbackRate !== undefined && Math.abs(media.playbackRate - start.playbackRate) >= 0.0001) {
      throw new Error("Recording playback rate unavailable");
    }
  } catch (error) {
    if (cancel.signal.aborted) return false;
    release(false);
    throw error;
  }
  // Before play() resolves, a decoding error rejects it and lets the lesson
  // use its timed caption. Do not report completion for an unstarted clip.
  started = true;
  media.onerror = finish;
  reportStart(start, actualOffsetMs);
  if (onClock) publishClock(onClock, {
    setRate(next) {
      if (!cancel.signal.aborted && next !== media.playbackRate) setRate(next);
    },
    read: () => {
      if (cancel.signal.aborted || !Number.isFinite(media.duration) || media.duration <= 0 || !Number.isFinite(media.currentTime)) return null;
      return { positionMs: Math.max(0, Math.min(media.duration, media.currentTime)) * 1000, durationMs: media.duration * 1000 };
    },
  });
  return true;
}

function blobArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === "function") return blob.arrayBuffer();
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error ?? new Error("Unable to read audio data"));
    reader.readAsArrayBuffer(blob);
  });
}

function getCtx(): AudioContext | null {
  if (ctx?.state === "closed") ctx = null;
  if (ctx) return ctx;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctor) return null;
  ctx = new Ctor();
  return ctx;
}

async function routeToCurrentDefaultOutput(c: AudioContext): Promise<void> {
  const sinkable = c as AudioContext & {
    setSinkId?: (sinkId: string) => Promise<void>;
  };
  if (typeof sinkable.setSinkId !== "function") return;
  try {
    // Re-apply the browser's current default output before playback. A long-
    // lived AudioContext can remain attached to the device that was default
    // when the whiteboard tab first opened (for example laptop speakers before
    // a headset was connected), while a newly opened video tab uses the new
    // default. Chrome accepts an empty sink id as "current system default".
    await sinkable.setSinkId("");
  } catch {
    // Not all browsers implement speaker selection. The ordinary destination
    // remains usable, so lack of this optional API must not block playback.
  }
}

/** Call from inside a user-gesture handler (the entry click / orb tap) to
 *  unlock playback for the rest of the session. */
export function unlockAudio(): void {
  // The APK explicitly allows media playback without a fresh user gesture and
  // uses Android's media decoder, so it does not need a Web Audio context.
  if (shouldUseAndroidMediaPipeline()) return;
  const c = getCtx();
  if (!c) return;
  void routeToCurrentDefaultOutput(c);
  if (c.state === "suspended") void c.resume();
}

/** Stop whatever is currently playing. Fires the interrupted clip's
 *  `onEnded` callback (exactly once) so callers awaiting playback
 *  completion resolve — nulling the handler without invoking it left
 *  `playOne`'s promise pending forever and no later reply ever played. */
export function stopAudio(): void {
  if (pendingEnd) {
    const ending = pendingEnd;
    pendingEnd = null;
    clearTimeout(ending.timer);
    ending.signal?.removeEventListener("abort", ending.onAbort);
    ending.onEnded();
  }
  if (stopCurrentMedia) {
    stopCurrentMedia();
    return;
  }
  if (!current) return;
  const src = current;
  const onEnded = currentOnEnded;
  current = null;
  currentOnEnded = null;
  // Detach the DOM handler first: stop() makes the source fire `ended`
  // asynchronously, and we invoke the completion callback ourselves below —
  // detaching keeps it to exactly one invocation.
  src.onended = null;
  try {
    src.stop();
  } catch {
    // already stopped / ended
  }
  onEnded?.();
}

/** Decode + play an audio blob through the unlocked context. Resolves true if
 *  playback started, false if Web Audio is unavailable. `onEnded` fires
 *  exactly once per started clip — when it finishes, when it is interrupted
 *  via `stopAudio`, or when a newer clip supersedes it. Throws if decode or
 *  start fails — caller handles fallback. */
export async function playAudioBlob(
  blob: Blob,
  onEnded: () => void,
  signal?: AbortSignal,
  onClock?: (clock: AudioPlaybackClock) => void,
  start?: AudioStart,
): Promise<boolean> {
  if (signal?.aborted) return false;
  // AudioBufferSourceNode resamples speech when its playbackRate changes.
  // Stay on one media element through every speed change, including 1×.
  if (start?.playbackRate !== undefined || shouldUseAndroidMediaPipeline()) {
    return playWithMediaPipeline(blob, onEnded, signal, onClock, start);
  }
  const c = getCtx();
  if (!c) return false;
  await routeToCurrentDefaultOutput(c);
  if (c.state === "suspended") {
    try {
      await c.resume();
    } catch {
      // continue — decode/start may still succeed (or throw to the caller)
    }
  }
  if (signal?.aborted) return false;
  const arrayBuf = await blobArrayBuffer(blob);
  if (signal?.aborted) return false;
  const audioBuf = await c.decodeAudioData(arrayBuf);
  if (signal?.aborted) return false;
  stopAudio();
  const offsetSeconds = start && Number.isFinite(start.offsetMs) && start.offsetMs > 0 ? start.offsetMs / 1000 : 0;
  if (offsetSeconds > 0 && offsetSeconds >= audioBuf.duration) {
    // Asked to start at or past its end: nothing is left to say.
    reportStart(start, start!.offsetMs);
    endSoon(onEnded, signal);
    return true;
  }
  const src = c.createBufferSource();
  src.buffer = audioBuf;
  src.connect(c.destination);
  src.onended = () => {
    if (current === src) {
      current = null;
      currentOnEnded = null;
    }
    onEnded();
  };
  current = src;
  currentOnEnded = onEnded;
  const anchor = c.currentTime;
  src.start(0, offsetSeconds);
  reportStart(start, offsetSeconds * 1000);
  if (onClock) publishClock(onClock, {
    read: () => {
      if (current !== src || signal?.aborted || c.state === "closed" || !Number.isFinite(audioBuf.duration) || !Number.isFinite(c.currentTime)) return null;
      const position = offsetSeconds + (c.currentTime - anchor);
      return { positionMs: Math.max(0, Math.min(audioBuf.duration, position)) * 1000, durationMs: audioBuf.duration * 1000 };
    },
  });
  return true;
}
