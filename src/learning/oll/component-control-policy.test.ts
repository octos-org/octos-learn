import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { collapsedControlsEnabled, useCollapsedControls } from "./component-control-policy";

const stored = vi.hoisted(() => new Set<string>());
vi.mock("../learning-document-store", () => ({ hasStoredInk: (key: string) => stored.has(key) }));
const base = { enabled: true, sessionId: "s" as string | undefined, mergeSourceId: undefined as string | undefined, hasInk: false };
const policy = (props: Partial<typeof base> = {}) => renderHook((next) => useCollapsedControls(next), { initialProps: { ...base, ...props } });

describe("whether a board's component controls are put away", () => {
  beforeEach(() => { stored.clear(); localStorage.clear(); });
  afterEach(() => vi.unstubAllEnvs());

  it("is on unless the build explicitly sets false", () => {
    for (const [value, on] of [[undefined, true], ["", true], ["false", false], ["true", true]] as const) {
      vi.stubEnv("VITE_COLLAPSED_COMPONENT_CONTROLS", value);
      expect(collapsedControlsEnabled()).toBe(on);
    }
    expect(policy({ enabled: false }).result.current).toBe(false);
    expect(policy().result.current).toBe(true);
  });

  it("leaves a board with earlier handwriting with the panels it was written around, in a replay too", () => {
    stored.add("octos-learning-ink:v1:s");
    expect(policy({ hasInk: true }).result.current).toBe(false);
    expect(policy({ sessionId: "replay", mergeSourceId: "s" }).result.current).toBe(false);
    expect(policy({ sessionId: "other" }).result.current).toBe(true);
  });

  it("keeps a board written on without panels that way, through a reload, a replay and the switch turned off", () => {
    const board = policy();
    board.rerender({ ...base, hasInk: true });
    stored.add("octos-learning-ink:v1:s");
    expect(board.result.current).toBe(true);
    expect(policy({ enabled: false, hasInk: true }).result.current).toBe(true);
    expect(policy({ enabled: false, sessionId: "replay", mergeSourceId: "s" }).result.current).toBe(true);
  });
});
