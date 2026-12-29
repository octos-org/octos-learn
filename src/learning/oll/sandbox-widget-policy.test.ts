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
    "OctosNativeAsr", "OctosNativePose", "OctosNativeSound", "__octosNativeHost", "Capacitor", "Android"])("rejects the presence of %s", name => {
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

  const trusted = "https://learn.pitun.cc";
  const marker = "__octosNativeBridgesIsolated";
  function tvWindow(origin = trusted, top = true) {
    const frame = { origin, top: {}, OctosNativeInk: {}, OctosNativeByok: {} };
    if (top) frame.top = frame;
    vi.stubGlobal("window", frame);
    document.documentElement.dataset.runtimePlatform = "android";
    vi.stubGlobal("navigator", { userAgent: "Android TV; wv)", userAgentData: { platform: "Android" } });
    return frame;
  }

  it.each(["android", "production"])("enables isolated TV bridges in %s builds", mode => {
    vi.stubEnv("MODE", mode);
    const host = { isIsolated: vi.fn((token: string) => token === "valid") };
    const frame = Object.assign(tvWindow(), { __octosNativeHost: host });
    const rawHost = frame.__octosNativeHost;
    Reflect.deleteProperty(frame, "__octosNativeHost");
    Object.defineProperty(frame, marker, {
      value: Object.freeze(() => rawHost.isIsolated("valid") === true),
      writable: false, configurable: false,
    });
    expect("__octosNativeHost" in window).toBe(false);
    expect(canEnableSandboxWidgets()).toBe(true);
    expect(host.isIsolated).toHaveBeenCalledWith("valid");
    host.isIsolated.mockReturnValueOnce(false);
    expect(canEnableSandboxWidgets()).toBe(false);
    Object.assign(frame, { __octosNativeHost: host });
    expect(canEnableSandboxWidgets()).toBe(false);
    expect(host.isIsolated).toHaveBeenCalledTimes(2);
  });

  it("rejects a mutable true marker on the trusted Android top window", () => {
    Object.assign(tvWindow(), { __octosNativeBridgesIsolated: true });
    expect(canEnableSandboxWidgets()).toBe(false);
  });
  it.each([{ writable: true }, { configurable: true }])("rejects replaceable verifiers %o", flags => {
    const verify = vi.fn(() => true);
    Object.defineProperty(tvWindow(), marker, { value: verify, ...flags });
    expect(canEnableSandboxWidgets()).toBe(false);
    expect(verify).not.toHaveBeenCalled();
  });
  it.each([true, false, "true", () => "true", () => { throw new Error("Bridge unavailable"); }])(
    "rejects invalid locked isolation markers and failed calls (%s)", value => {
      Object.defineProperty(tvWindow(), marker, { value });
      expect(canEnableSandboxWidgets()).toBe(false);
    },
  );
  it("rejects inherited verifiers", () => {
    Object.setPrototypeOf(tvWindow(), Object.defineProperty({}, marker, { value: () => true }));
    expect(canEnableSandboxWidgets()).toBe(false);
  });
  it.each([
    [trusted, false], ["null", true], ["https://learn.pitun.cc:8443", true], ["https://other.example", true],
  ])("rejects isolation outside the trusted top window (origin %s, top %s)", (origin, top) => {
    const verify = vi.fn(() => true);
    Object.defineProperty(tvWindow(origin, top), marker, { value: verify });
    expect(canEnableSandboxWidgets()).toBe(false);
    expect(verify).not.toHaveBeenCalled();
  });
});
