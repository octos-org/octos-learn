import { onIdentityChange } from "./use-signed-in-token";

/** Android WebView 101 supports AbortController but not AbortSignal.timeout. */
export function historyRequestTimeout(milliseconds: number): AbortSignal {
  if (typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(milliseconds);
  const controller = new AbortController();
  setTimeout(() => controller.abort(new DOMException('Request timed out', 'TimeoutError')), milliseconds);
  return controller.signal;
}

/**
 * For a read: stopped after a while, and at once when `changed()` says that another account has signed in.
 * AbortSignal.any is newer than WebView 101.
 */
export function readSignal(milliseconds: number, changed: () => boolean): { signal: AbortSignal; abort: () => void; done: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException('Request timed out', 'TimeoutError')), milliseconds);
  const stopWatching = onIdentityChange(() => { if (changed()) controller.abort(new DOMException('The account changed', 'AbortError')); });
  return { signal: controller.signal, abort: () => controller.abort(), done: () => { clearTimeout(timer); stopWatching(); } };
}
