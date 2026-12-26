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
 * required.
 */

let ctx: AudioContext | null = null;
let current: AudioBufferSourceNode | null = null;
let currentMedia: HTMLAudioElement | null = null;
let currentMediaUrl: string | null = null;
let currentMediaOnEnded: (() => void) | null = null;
// Completion callback for `current`, kept alongside it so `stopAudio` can
// fire it on interrupt. `playOne` (use-voice-conversation.ts) awaits this
// callback; orphaning it wedges the reply drain loop's `playingRef` latch
// and permanently silences every later reply.
let currentOnEnded: (() => void) | null = null;
// Cancels the current Android clip's metadata and seek waits when it is stopped or replaced.
let currentMediaCancel: AbortController | null = null;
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
  onStarted?: (actualOffsetMs: number) => void;
}

/** How long Android's media element may take to load metadata or seek before the clip starts from 0 instead. */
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
 * Android: before audible playback, the element's metadata must say how long the clip is and that the offset can be
 * reached; then it seeks there. Anything else (no metadata in time, no seekable range, a failed or cancelled seek)
 * starts the clip from 0. Returns where it starts, or null when the clip should not play (at or past its end, aborted).
 */
async function seekAndroidMedia(media: HTMLAudioElement, offsetMs: number, signal: AbortSignal): Promise<number | null> {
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

function releaseCurrentMedia(invokeEnded: boolean): void {
  if (!currentMedia) return;
  const media = currentMedia;
  const url = currentMediaUrl;
  const onEnded = currentMediaOnEnded;
  currentMedia = null;
  currentMediaUrl = null;
  currentMediaOnEnded = null;
  media.onended = null;
  media.onerror = null;
  currentMediaCancel?.abort();
  currentMediaCancel = null;
  try {
    media.pause();
  } catch {
    // already stopped / detached
  }
  if (url) URL.revokeObjectURL(url);
  if (invokeEnded) onEnded?.();
}

async function playWithAndroidMediaPipeline(
  blob: Blob,
  onEnded: () => void,
  signal?: AbortSignal,
  onClock?: (clock: AudioPlaybackClock) => void,
  start?: AudioStart,
): Promise<boolean> {
  if (signal?.aborted) return false;
  stopAudio();
  const url = URL.createObjectURL(blob);
  const media = new Audio();
  media.preload = "auto";
  media.src = url;
  currentMedia = media;
  currentMediaUrl = url;
  currentMediaOnEnded = onEnded;
  // Stopped, replaced or its request aborted: the metadata and seek waits end at once.
  const cancel = new AbortController();
  currentMediaCancel = cancel;
  const forwardAbort = () => cancel.abort();
  signal?.addEventListener("abort", forwardAbort, { once: true });
  media.onended = () => {
    if (currentMedia !== media) return;
    releaseCurrentMedia(false);
    onEnded();
  };
  media.onerror = () => {
    if (currentMedia !== media) return;
    releaseCurrentMedia(false);
    onEnded();
  };

  let actualOffsetMs = 0;
  if (start && start.offsetMs > 0) {
    const reached = await seekAndroidMedia(media, start.offsetMs, cancel.signal);
    if (currentMedia !== media || signal?.aborted) {
      signal?.removeEventListener("abort", forwardAbort);
      if (currentMedia === media) releaseCurrentMedia(false);
      return false;
    }
    if (reached === null) {
      // Asked to start at or past its end: nothing is left to say.
      signal?.removeEventListener("abort", forwardAbort);
      releaseCurrentMedia(false);
      reportStart(start, start.offsetMs);
      endSoon(onEnded, signal);
      return true;
    }
    actualOffsetMs = reached;
  }
  try {
    // Android's native media pipeline can decode the response incrementally.
    // This avoids Blob.arrayBuffer() + decodeAudioData(), both expensive (and
    // the former absent) on Chromium-era Android 8 System WebViews.
    await Promise.resolve(media.play());
  } catch (error) {
    signal?.removeEventListener("abort", forwardAbort);
    if (currentMedia === media) releaseCurrentMedia(false);
    throw error;
  }
  signal?.removeEventListener("abort", forwardAbort);
  // Stopped or replaced while it was starting: it did not start for this request.
  if (currentMedia !== media || signal?.aborted) {
    if (currentMedia === media) releaseCurrentMedia(false);
    return false;
  }
  reportStart(start, actualOffsetMs);
  if (onClock) publishClock(onClock, { read: () => {
    if (currentMedia !== media || signal?.aborted || !Number.isFinite(media.duration) || media.duration <= 0 || !Number.isFinite(media.currentTime)) return null;
    return { positionMs: Math.max(0, Math.min(media.duration, media.currentTime)) * 1000, durationMs: media.duration * 1000 };
  } });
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
  if (currentMedia) {
    releaseCurrentMedia(true);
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
  if (shouldUseAndroidMediaPipeline()) {
    return playWithAndroidMediaPipeline(blob, onEnded, signal, onClock, start);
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
  let anchor = c.currentTime;
  let position = offsetSeconds;
  let rate = 1;
  const elapsed = () => position + (c.currentTime - anchor) * rate;
  src.start(0, offsetSeconds);
  reportStart(start, offsetSeconds * 1000);
  if (onClock) publishClock(onClock, {
    setRate(next) {
      if (current !== src || next === rate || !(next >= .5 && next <= 2)) return;
      position = elapsed();
      anchor = c.currentTime;
      rate = next;
      src.playbackRate.value = next;
    },
    read: () => {
      if (current !== src || signal?.aborted || c.state === "closed" || !Number.isFinite(audioBuf.duration) || !Number.isFinite(c.currentTime)) return null;
      return { positionMs: Math.max(0, Math.min(audioBuf.duration, elapsed())) * 1000, durationMs: audioBuf.duration * 1000 };
    },
  });
  return true;
}
