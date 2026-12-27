import { isAndroidRuntime } from "./board-chrome-insets";

const nativeMarkers = [
  "OctosNativeInk", "OctosNativeAudio", "OctosNativeByok", "OctosNativeTts",
  "OctosNativeAsr", "OctosNativePose", "OctosNativeSound", "Capacitor", "Android",
];

// Native interfaces may be exposed to every frame, even in a Web build.
// Check at each use so a late bridge injection also disables Coach opt-in.
export function canEnableSandboxWidgets(): boolean {
  try {
    if (import.meta.env.MODE === "android" || typeof window === "undefined"
      || typeof document === "undefined" || !document.documentElement
      || typeof navigator === "undefined" || isAndroidRuntime()) return false;
    const platform = (navigator as Navigator & { userAgentData?: { platform?: unknown } }).userAgentData?.platform;
    if (typeof platform === "string" && /android/iu.test(platform)) return false;
    const ua = navigator.userAgent;
    return typeof ua === "string" && Boolean(ua.trim())
      && !/android|webview\b|;\s*wv\)/iu.test(ua)
      && !nativeMarkers.some(name => name in window);
  } catch {
    return false;
  }
}
