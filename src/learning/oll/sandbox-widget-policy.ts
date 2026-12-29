import { isAndroidRuntime } from "./board-chrome-insets";

const nativeMarkers = [
  "OctosNativeInk", "OctosNativeAudio", "OctosNativeByok", "OctosNativeTts",
  "OctosNativeAsr", "OctosNativePose", "OctosNativeSound", "__octosNativeHost", "Capacitor", "Android",
];

// Native interfaces may be exposed to every frame, even in a Web build.
// Check at each use so a late bridge injection also disables Coach opt-in.
export function canEnableSandboxWidgets(): boolean {
  try {
    if (typeof window === "undefined" || typeof document === "undefined"
      || !document.documentElement || typeof navigator === "undefined") return false;
    // The APK locks the verifier in place only after hiding the raw host.
    // window.origin reflects a sandbox's opaque origin even for inherited URLs.
    if ("__octosNativeBridgesIsolated" in window) {
      if (window !== window.top || window.origin !== "https://learn.pitun.cc" || "__octosNativeHost" in window) return false;
      const verifier = Object.getOwnPropertyDescriptor(window, "__octosNativeBridgesIsolated");
      return verifier?.writable === false && verifier.configurable === false
        && typeof verifier.value === "function" && verifier.value() === true;
    }
    if (import.meta.env.MODE === "android" || isAndroidRuntime()) return false;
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
