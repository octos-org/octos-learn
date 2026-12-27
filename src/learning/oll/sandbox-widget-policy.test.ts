import { afterEach, describe, expect, it, vi } from "vitest";
import { canEnableSandboxWidgets } from "./sandbox-widget-policy";

describe("sandbox widget host policy", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    delete document.documentElement.dataset.runtimePlatform;
  });

  it.each(["Mozilla/5.0 (Windows NT 10.0) Chrome/130.0", "Mozilla/5.0 (iPhone) Mobile/15E148 Safari/604.1"])("allows Web %s", userAgent => {
    vi.stubGlobal("navigator", { userAgent });
    expect(canEnableSandboxWidgets()).toBe(true);
  });
  it.each(["", "  ", "Mozilla/5.0 (Linux; Android 14)", "Mozilla/5.0 (Linux; wv)", "Mozilla/5.0 WebView/130", "iPhone WKWebView/1"])("rejects UA %s", userAgent => {
    vi.stubGlobal("navigator", { userAgent });
    expect(canEnableSandboxWidgets()).toBe(false);
  });
  it.each(["Android", "aNdRoId"])("rejects %s Client Hints even with a desktop UA", platform => {
    vi.stubGlobal("navigator", {
      userAgent: "Mozilla/5.0 (Windows NT 10.0) Chrome/130.0",
      userAgentData: { platform },
    });
    expect(canEnableSandboxWidgets()).toBe(false);
  });
  it("allows desktop Chrome with non-Android Client Hints", () => {
    vi.stubGlobal("navigator", {
      userAgent: "Mozilla/5.0 (Windows NT 10.0) Chrome/130.0",
      userAgentData: { platform: "Windows" },
    });
    expect(canEnableSandboxWidgets()).toBe(true);
  });
  it.each(["window", "document", "navigator"])("fails closed without %s", name => {
    vi.stubGlobal(name, undefined);
    expect(canEnableSandboxWidgets()).toBe(false);
  });
  it.each(["OctosNativeInk", "OctosNativeAudio", "OctosNativeByok", "OctosNativeTts",
    "OctosNativeAsr", "OctosNativePose", "OctosNativeSound", "Capacitor", "Android"])("rejects the presence of %s", name => {
    vi.stubGlobal(name, null);
    expect(canEnableSandboxWidgets()).toBe(false);
  });
  it("rejects Android builds before the DOM marker is installed", () => {
    vi.stubEnv("MODE", "android");
    expect(canEnableSandboxWidgets()).toBe(false);
  });
  it("rejects the Android DOM marker in a Web build", () => {
    document.documentElement.dataset.runtimePlatform = "android";
    expect(canEnableSandboxWidgets()).toBe(false);
  });
});
