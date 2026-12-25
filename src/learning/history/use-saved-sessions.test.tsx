import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { setSelectedProfileId, setToken } from "@/api/client";
import { createUiProtocolBridge, METHODS } from "@/runtime/ui-protocol-bridge";
import { __resetUiProtocolRuntimeForTest, __setActiveBridgeForTest, stopAuxBridge } from "@/runtime/ui-protocol-runtime";
import { PROJECTION_ENVELOPE_V2_FEATURE } from "@/store/projection-store";
import { getLearningSession } from "../learning-session-store";
import { useSavedSessions } from "./use-saved-sessions";

vi.mock("../worksheet/worksheet-boards", () => ({ findWorksheetBoards: async () => {} }));

// Each socket keeps the profile it opened with across browser identity changes.
class ProfileSocket {
  readonly owner = localStorage.getItem("selected_profile");
  readonly OPEN = 1;
  readyState = this.OPEN;
  onopen?: () => void;
  onmessage?: (event: MessageEvent) => void;
  constructor() { queueMicrotask(() => this.onopen?.()); }
  close() { this.readyState = 3; }
  send(text: string) {
    const { method, id } = JSON.parse(text);
    const result = {
      [METHODS.SESSION_OPEN]: { opened: { session_id: "board", active_profile_id: this.owner,
        capabilities: { supported_features: [PROJECTION_ENVELOPE_V2_FEATURE] } } },
      [METHODS.SESSION_LIST]: { sessions: [{ id: `learn-100-${this.owner}`, title: "Lesson" }] },
      [METHODS.SESSION_FILES_LIST]: { files: [{ filename: "one.octos-lesson.json", path: "/lesson.json" }] },
    }[method];
    queueMicrotask(() => this.onmessage?.(new MessageEvent("message", {
      data: JSON.stringify({ jsonrpc: "2.0", id, result }),
    })));
  }
}

afterEach(() => {
  cleanup();
  __resetUiProtocolRuntimeForTest();
  vi.unstubAllGlobals();
  localStorage.clear();
});

it("coalesces concurrent discovery results into one list refresh", async () => {
  vi.stubGlobal("WebSocket", ProfileSocket);
  setToken("session");
  setSelectedProfileId("profile-a");
  const lists = new Set();
  const { result } = renderHook(() => {
    const saved = useSavedSessions();
    lists.add(saved.sessions);
    return saved;
  });
  const refresh = result.current.refresh;
  await waitFor(() => expect(result.current.search).toBe("done"));
  expect(lists.size).toBe(2);
  expect(result.current.refresh).toBe(refresh);
  await stopAuxBridge();
});

it.each(["board", "auxiliary"])("keeps a stale %s socket's lessons out of the next profile's drawer and index", async kind => {
  vi.stubGlobal("WebSocket", ProfileSocket);
  setToken("session");
  setSelectedProfileId("profile-a");
  const bridge = kind === "board" ? createUiProtocolBridge() : null;
  if (bridge) {
    await bridge.start({ sessionId: "board" });
    __setActiveBridgeForTest("board", bridge);
  }
  try {
    const { result, unmount } = renderHook(() => useSavedSessions());
    await waitFor(() => expect(result.current.search).toBe("done"));
    expect(result.current.sessions.map(s => s.id)).toEqual(["learn-100-profile-a"]);
    await act(async () => setSelectedProfileId("profile-b"));
    await waitFor(() => expect(result.current.search).not.toBe("running"));
    expect(getLearningSession("learn-100-profile-a", "profile-b")).toBeNull();
    expect(result.current.sessions).toEqual([]);
    expect(getLearningSession("learn-100-profile-a", "profile-a")).toBeTruthy();

    unmount();
    if (bridge) {
      await bridge.stop();
      await bridge.start({ sessionId: "board" });
    } else {
      await stopAuxBridge();
    }
    const reopened = renderHook(() => useSavedSessions());
    await waitFor(() => expect(reopened.result.current.search).toBe("done"));
    expect(reopened.result.current.sessions.map(s => s.id)).toEqual(["learn-100-profile-b"]);
  } finally { await bridge?.stop(); }
});
