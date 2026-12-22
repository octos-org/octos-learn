import { describe, expect, it } from "vitest";
import {
  INK_SELECTION_FORMAT,
  INK_SELECTION_FORMAT_VERSION,
  inkSvgChecksum,
  type InkSelectionSnapshot,
} from "octos-lesson-language/ink-runtime";
import {
  addSelectionSource,
  buildSelectionClassificationActionArguments,
  buildSelectionEnhancementActionArguments,
  buildSelectionEnhancementTurnContext,
  formatSelectionLessonRequest,
  inlineComputedStyles,
  loadSelectionEnhancementState,
  parseSelectionClassificationMetadata,
  removeSelectionSources,
  saveSelectionEnhancementState,
  setSelectionEnhancementCardLayout,
  selectionEnhancementCardLayoutsStorageKey,
  selectionEnhancementStorageKey,
  selectionArtifactMatchesSource,
  selectionArtifactTargetsExist,
  selectionBoardContextTargetsExist,
  validateSelectionEnhancementArtifact,
} from "./selection-enhancements";
import { isRecoverableStorageLocked } from "./recoverable-storage";

class MemoryStorage implements Storage {
  private readonly values = new Map<string, string>();
  get length() { return this.values.size; }
  clear() { this.values.clear(); }
  getItem(key: string) { return this.values.get(key) ?? null; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  removeItem(key: string) { this.values.delete(key); }
  setItem(key: string, value: string) { this.values.set(key, value); }
}

async function source(): Promise<InkSelectionSnapshot> {
  const svg = '<svg data-oll-ink-selection="1"><path d="M0 0L10 10"/></svg>';
  const region = {
    kind: "rectangle" as const,
    closed: true,
    points: [
      { x: 20, y: 30 },
      { x: 120, y: 30 },
      { x: 120, y: 90 },
      { x: 20, y: 90 },
    ],
  };
  const componentIds = ["stroke:source-1"];
  return {
    format: INK_SELECTION_FORMAT,
    format_version: INK_SELECTION_FORMAT_VERSION,
    source_id: "source-1",
    document_id: "ink-1",
    document_version: 2,
    created_at: "2026-08-14T10:00:00.000Z",
    bounds: { x: 20, y: 30, width: 100, height: 60 },
    region,
    component_ids: componentIds,
    checksum: {
      algorithm: "sha-256",
      value: await inkSvgChecksum(JSON.stringify({
        svg,
        region,
        component_ids: componentIds,
      })),
    },
    svg,
  };
}

describe("selection enhancement persistence", () => {
  it("removes erased selection sources without deleting independent answers", async () => {
    const selection = await source();
    const state = {
      profile: "octos.selection-enhancement-state" as const,
      version: "0.1" as const,
      session_id: "selection-source-removal",
      sources: [selection],
      hidden_enhancement_turn_ids: ["already-hidden"],
    };
    expect(removeSelectionSources(
      state,
      [selection.source_id],
      ["explanation-turn", "plot-turn"],
    )).toEqual({
      ...state,
      sources: [],
      hidden_enhancement_turn_ids: ["already-hidden"],
    });
  });

  it("persists card position, scale, minimized state, and manual placement", async () => {
    const storage = new MemoryStorage();
    const state = setSelectionEnhancementCardLayout({
      profile: "octos.selection-enhancement-state",
      version: "0.1",
      session_id: "layout-session",
      sources: [],
      hidden_enhancement_turn_ids: [],
      card_layouts: {},
    }, "turn-1", {
      x: 280,
      y: 140,
      scale: 1.2,
      minimized: true,
      manually_positioned: true,
    });
    saveSelectionEnhancementState(state, storage);
    await expect(loadSelectionEnhancementState("layout-session", storage))
      .resolves.toMatchObject({
        card_layouts: {
          "turn-1": {
            x: 280,
            y: 140,
            scale: 1.2,
            minimized: true,
            manually_positioned: true,
          },
        },
      });
  });

  it("persists card layouts even when historical selection state is locked", async () => {
    const storage = new MemoryStorage();
    const sessionId = "locked-layout-session";
    const stateKey = selectionEnhancementStorageKey(sessionId);
    storage.setItem(stateKey, "{");
    const recovered = await loadSelectionEnhancementState(sessionId, storage);
    expect(isRecoverableStorageLocked(storage, stateKey)).toBe(true);

    const next = setSelectionEnhancementCardLayout(recovered, "turn-locked", {
      x: 410,
      y: 260,
      scale: 1,
      minimized: false,
      manually_positioned: true,
    });
    expect(saveSelectionEnhancementState(next, storage)).toBe(false);
    expect(storage.getItem(selectionEnhancementCardLayoutsStorageKey(sessionId)))
      .not.toBeNull();

    await expect(loadSelectionEnhancementState(sessionId, storage))
      .resolves.toMatchObject({
        card_layouts: {
          "turn-locked": {
            x: 410,
            y: 260,
            manually_positioned: true,
          },
        },
      });
  });

  it("builds a bounded selection-classification action and validates its metadata", async () => {
    const selection = await source();
    const argumentsValue = buildSelectionClassificationActionArguments({
      turnId: "classification-1",
      mediaPath: "turn_media/selection.png",
      source: selection,
      boardContext: {
        boardId: "board-1",
        boardRevision: 3,
        targets: [],
      },
    });
    expect(argumentsValue).toEqual({
      paths: ["turn_media/selection.png"],
      turn_id: "classification-1",
      source: {
        source_id: selection.source_id,
        document_id: selection.document_id,
        document_version: selection.document_version,
        bounds: selection.bounds,
        checksum: selection.checksum,
      },
      board: { board_id: "board-1", revision: 3, targets: [] },
    });
    expect(parseSelectionClassificationMetadata({
      selection_classification: {
        kind: "math",
        content: " y=x^2 ",
        confidence: "high",
      },
    })).toEqual({ kind: "math", content: "y=x^2", confidence: "high" });
    expect(() => parseSelectionClassificationMetadata({
      selection_classification: {
        kind: "plot-tool",
        content: "y=x^2",
        confidence: "high",
      },
    })).toThrow(/类型无效/);
  });

  it("passes exact selection identity to the direct skill action", async () => {
    const selection = await source();
    selection.bounds.x = 12.6666666667;
    const argumentsValue = buildSelectionEnhancementActionArguments({
      sessionId: "session-1",
      turnId: "turn-1",
      mediaPath: "turn_media/selection.png",
      source: selection,
      contentKind: "math",
      recognizedContent: "y = sin(x)",
      recognitionConfidence: "high",
      learnerRequest: "解释这部分",
      toolId: "explain",
      deliveryMode: "card",
      boardContext: {
        boardId: "board-1",
        boardRevision: 8,
        targets: [{
          target_id: "plot:curve",
          node_id: "plot",
          element_id: "curve",
          kind: "plot-curve",
          label: "y = sin(x)",
          value: { expression: "sin(x)" },
          world_bounds: { x: 200, y: 100, width: 300, height: 180 },
          overlap: .75,
          distance: 0,
          z_index: 2,
        }],
      },
    });
    expect(argumentsValue).toMatchObject({
      delivery_mode: "card",
      paths: ["turn_media/selection.png"],
      recognized_content: "y = sin(x)",
      recognition_confidence: "high",
      source: { bounds: { x: 12.6666666667 } },
      board: {
        board_id: "board-1",
        revision: 8,
        targets: [{ value_json: '{"expression":"sin(x)"}' }],
      },
    });
  });

  it("always sends a selected card's value as whole JSON within the skill's 2,000-character limit", async () => {
    const valueSent = (value: Record<string, unknown>) => async () => {
      const args = buildSelectionClassificationActionArguments({ sessionId: "s", turnId: "t", mediaPath: "m.png", source: await source(),
        boardContext: { boardId: "b", boardRevision: 1, targets: [{ target_id: "n", node_id: "n", kind: "node", label: "长公式", value, world_bounds: { x: 0, y: 0, width: 1, height: 1 }, overlap: 1, distance: 0, z_index: 1 }] } } as never);
      return (args.board as { targets: Array<{ value_json?: string }> }).targets[0]!.value_json;
    };
    // Cut at 2,000 characters this was not JSON, and the skill refused the whole question.
    const long = await valueSent({ latex: "\\frac{1}{2} + ".repeat(300) })();
    expect(long!.length).toBeLessThanOrEqual(2_000);
    expect(JSON.parse(long!).latex).toMatch(/^\\frac\{1\}\{2\} \+ .*…$/u);
    // Too long even with its texts shortened: left out, never cut.
    expect(await valueSent({ points: Array.from({ length: 900 }, (_, i) => i) })()).toBeUndefined();
    expect(await valueSent({ latex: "x^2" })()).toBe('{"latex":"x^2"}');
  });

  it("restores a checksummed source snapshot without editor component IDs", async () => {
    const storage = new MemoryStorage();
    const selection = await source();
    const state = addSelectionSource({
      profile: "octos.selection-enhancement-state",
      version: "0.1",
      session_id: "session-1",
      sources: [],
      hidden_enhancement_turn_ids: [],
    }, selection);
    saveSelectionEnhancementState(state, storage);

    await expect(loadSelectionEnhancementState("session-1", storage))
      .resolves.toEqual({ ...state, card_layouts: {} });
  });

  it("isolates a corrupted local snapshot without destroying its recoverable value", async () => {
    const storage = new MemoryStorage();
    const selection = await source();
    selection.svg = selection.svg.replace("10 10", "9 9");
    saveSelectionEnhancementState({
      profile: "octos.selection-enhancement-state",
      version: "0.1",
      session_id: "session-1",
      sources: [selection],
      hidden_enhancement_turn_ids: [],
    }, storage);

    const key = selectionEnhancementStorageKey("session-1");
    const raw = storage.getItem(key);
    await expect(loadSelectionEnhancementState("session-1", storage))
      .resolves.toMatchObject({ sources: [] });
    expect(storage.getItem(key)).toBe(raw);
    expect(isRecoverableStorageLocked(storage, key)).toBe(true);
    saveSelectionEnhancementState({
      profile: "octos.selection-enhancement-state",
      version: "0.1",
      session_id: "session-1",
      sources: [],
      hidden_enhancement_turn_ids: [],
    }, storage);
    expect(storage.getItem(key)).toBe(raw);
  });

  it("accepts source-linked plot and explicit unsupported artifacts", () => {
    const artifact = validateSelectionEnhancementArtifact({
      profile: "octos.selection-enhancement",
      version: "0.1",
      turn_id: "turn-1",
      created_at: "2026-08-14T10:00:01.000Z",
      source: {
        source_id: "source-1",
        document_id: "ink-1",
        document_version: 2,
        bounds: { x: 20, y: 30, width: 100, height: 60 },
        checksum: { algorithm: "sha-256", value: "a".repeat(64) },
      },
      interpretation: {
        kind: "math",
        content: "y=sin(x)",
        confidence: "high",
      },
      response: {
        kind: "plot",
        title: "正弦函数图像",
        text: "这是所选函数对应的图像。",
        expression: "sin(x)",
        x_range: { min: -6.28, max: 6.28 },
        y_range: { min: -1.2, max: 1.2 },
      },
    });
    expect(artifact.response.kind).toBe("plot");

    const unsupported = validateSelectionEnhancementArtifact({
      ...artifact,
      turn_id: "turn-unsupported",
      response: {
        kind: "unsupported",
        title: "暂时无法绘制",
        text: "这个表达式包含四个独立变量，不能直接显示为三维图像。",
        reason_code: "unsupported_variables",
        alternatives: ["固定其中一个变量后绘制三维切片"],
      },
    });
    expect(unsupported.response.kind).toBe("unsupported");

    const scene3d = validateSelectionEnhancementArtifact({
      ...artifact,
      turn_id: "turn-scene3d",
      response: {
        kind: "scene3d",
        title: "四次曲面",
        text: "拖动旋转查看这个三维曲面。",
        content: {
          title: "四次曲面",
          fallback: "x⁴+y⁴+z⁴=1",
          axes: true,
          camera: { yaw: .65, pitch: .45, zoom: 1 },
          objects: [{
            as: "selected-function",
            kind: "implicit_surface",
            expression: "x^4+y^4+z^4-1",
            level: 0,
            x_range: { min: -1.2, max: 1.2 },
            y_range: { min: -1.2, max: 1.2 },
            z_range: { min: -1.2, max: 1.2 },
          }],
        },
      },
    });
    expect(scene3d.response.kind).toBe("scene3d");

    const matchingSource = {
      format: INK_SELECTION_FORMAT,
      format_version: INK_SELECTION_FORMAT_VERSION,
      source_id: artifact.source.source_id,
      document_id: artifact.source.document_id,
      document_version: artifact.source.document_version,
      created_at: "2026-08-14T10:00:00.000Z",
      bounds: artifact.source.bounds,
      region: {
        kind: "rectangle",
        closed: true,
        points: [
          { x: 20, y: 30 },
          { x: 120, y: 30 },
          { x: 120, y: 90 },
          { x: 20, y: 90 },
        ],
      },
      component_ids: ["stroke:matching-source"],
      checksum: artifact.source.checksum,
      svg: "<svg />",
    } satisfies InkSelectionSnapshot;
    expect(selectionArtifactMatchesSource(artifact, matchingSource)).toBe(true);
    expect(selectionArtifactMatchesSource({
      ...artifact,
      source: {
        ...artifact.source,
        bounds: {
          ...artifact.source.bounds,
          x: artifact.source.bounds.x - 1e-12,
          height: artifact.source.bounds.height + 1e-12,
        },
      },
    }, matchingSource)).toBe(true);
    expect(selectionArtifactMatchesSource(artifact, {
      ...matchingSource,
      checksum: { algorithm: "sha-256", value: "b".repeat(64) },
    })).toBe(false);
    expect(selectionArtifactMatchesSource(artifact, {
      ...matchingSource,
      document_version: matchingSource.document_version + 1,
    })).toBe(false);

    expect(() => validateSelectionEnhancementArtifact({
      ...artifact,
      source: { ...artifact.source, source_id: "" },
    })).toThrow(/来源或说明/);
  });

  it("routes a turn to selection enhancement without embedding the source SVG", async () => {
    const selection = await source();
    const context = buildSelectionEnhancementTurnContext({
      sessionId: "session-1",
      turnId: "turn-selection-1",
      mediaPath: "uploads/selection.png",
      source: selection,
      contentKind: "math",
      learnerRequest: "请解释这条公式",
      lessonTitle: "二次函数",
    });

    expect(context).toContain("selection_artifact_tool: oll_enhance_selection");
    expect(context).toContain("lesson_artifact_policy: forbidden");
    expect(context).toContain("preserve_source_ink: required");
    expect(context).toContain(selection.checksum.value);
    expect(context).not.toContain(selection.svg);
  });

  it("records an explicit local tool and exact board targets without serializing the board", async () => {
    const selection = await source();
    const context = buildSelectionEnhancementTurnContext({
      sessionId: "session-1",
      turnId: "turn-selection-2",
      mediaPath: "uploads/selection-context.png",
      source: selection,
      contentKind: "math",
      toolId: "generate-plot",
      boardContext: {
        boardId: "board-1",
        boardRevision: 8,
        targets: [{
          target_id: "node-1:curve:sin",
          node_id: "node-1",
          element_id: "sin",
          kind: "plot-curve",
          label: "y = sin x",
          value: { expression: "sin(x)" },
          world_bounds: { x: 0, y: 0, width: 100, height: 60 },
          overlap: 0.9,
          distance: 0,
          z_index: 2,
        }],
      },
    });

    expect(context).toContain("selection_tool_id: generate-plot");
    expect(context).toContain("board_id: board-1");
    expect(context).toContain("node-1:curve:sin");
    expect(context).toContain('\\"expression\\":\\"sin(x)\\"');
    expect(context).toContain('"overlap":0.9');
    expect(context).not.toContain(selection.svg);
    expect(context).toContain("world_bounds");
  });

  it("accepts a v0.2 source-linked artifact and invalidates it when its exact board target disappears", () => {
    const artifact = validateSelectionEnhancementArtifact({
      profile: "octos.selection-enhancement",
      version: "0.2",
      turn_id: "turn-2",
      created_at: "2026-08-14T10:00:01.000Z",
      source: {
        source_id: "source-1",
        document_id: "ink-1",
        document_version: 2,
        bounds: { x: 20, y: 30, width: 100, height: 60 },
        checksum: { algorithm: "sha-256", value: "a".repeat(64) },
      },
      board: {
        board_id: "board-1",
        revision: 8,
        targets: [{
          target_id: "node-1:fragment:formula",
          node_id: "node-1",
          element_id: "node-1:fragment:formula",
          kind: "math-fragment",
          label: "x²+y²=k",
          value: { latex: "x^2+y^2=k" },
          world_bounds: { x: 100, y: 120, width: 160, height: 60 },
          overlap: 0.82,
          distance: 0,
          z_index: 3,
        }],
      },
      tool_id: "explain",
      interpretation: {
        kind: "math",
        content: "x²+y²=k",
        confidence: "high",
      },
      response: {
        kind: "explanation",
        title: "截线为什么是圆",
        text: "固定 k 后，半径为根号 k。",
      },
    });
    const matchingBoard = {
      board_id: "board-1",
      revision: 8,
      nodes: {
        "node-1": {
          id: "node-1",
          kind: "math",
          content: { fragments: [{ id: "node-1:fragment:formula", latex: "x^2+y^2=k" }] },
        },
      },
    };

    expect(selectionArtifactTargetsExist(artifact, matchingBoard as never)).toBe(true);
    expect(selectionArtifactTargetsExist(artifact, {
      ...matchingBoard,
      revision: 9,
    } as never)).toBe(false);
    expect(selectionBoardContextTargetsExist({
      boardId: "board-1",
      boardRevision: 8,
      targets: artifact.board!.targets as never,
    }, matchingBoard as never)).toBe(true);
    expect(selectionBoardContextTargetsExist({
      boardId: "board-1",
      boardRevision: 7,
      targets: artifact.board!.targets as never,
    }, matchingBoard as never)).toBe(false);
    expect(selectionArtifactTargetsExist(artifact, {
      ...matchingBoard,
      nodes: { "node-1": { ...matchingBoard.nodes["node-1"], content: { fragments: [] } } },
    } as never)).toBe(false);
    expect(() => validateSelectionEnhancementArtifact({
      ...artifact,
      tool_id: "model-invented-tool",
    })).toThrow(/来源或说明/);

    const tableArtifact = validateSelectionEnhancementArtifact({
      ...artifact,
      board: {
        board_id: "board-1",
        revision: 9,
        targets: [{
          target_id: "table-1:table:row:0:column:1",
          node_id: "table-1",
          element_id: "table-1:table:row:0:column:1",
          kind: "table-cell",
          label: "第二列",
          value: "42",
          world_bounds: { x: 40, y: 50, width: 80, height: 32 },
          overlap: 1,
          distance: 0,
          z_index: 2,
        }],
      },
    });
    const tableBoard = {
      board_id: "board-1",
      revision: 9,
      nodes: {
        "table-1": {
          id: "table-1",
          kind: "table",
          content: { columns: ["a", "b"], rows: [[1, 42]] },
        },
      },
    };
    expect(selectionArtifactTargetsExist(tableArtifact, tableBoard as never)).toBe(true);
    expect(selectionArtifactTargetsExist(tableArtifact, {
      ...tableBoard,
      nodes: {
        "table-1": {
          ...tableBoard.nodes["table-1"],
          content: { columns: ["a"], rows: [[1]] },
        },
      },
    } as never)).toBe(false);
  });
});


describe("versioned board writing", () => {
  it("requires v0.3 and rejects ambiguous content versions", async () => {
    const selection = await source();
    const artifact = {
      profile: "octos.selection-enhancement", version: "0.3", turn_id: "board-writing",
      created_at: "2026-09-07T00:00:00Z", source: selection,
      board: { board_id: "board", revision: 1, targets: [] }, tool_id: "custom-question",
      interpretation: { kind: "math", content: "y=x^2+z^3", confidence: "high" },
      response: { kind: "board_writing", title: "等价整理", text: "等价整理为：\nx^2+z^3-y=0", lines: ["等价整理为：", "x^2+z^3-y=0"] },
    };
    expect(validateSelectionEnhancementArtifact(artifact)).toEqual(artifact);
    expect(() => validateSelectionEnhancementArtifact({ ...artifact, response: { ...artifact.response, lines: ["另一份公式"] } })).toThrow();
    expect(() => validateSelectionEnhancementArtifact({ ...artifact, version: "0.2" })).toThrow();
    expect(() => validateSelectionEnhancementArtifact({ ...artifact, response: { kind: "explanation", title: "说明", text: "说明" } })).toThrow();
  });
});

describe("inlineComputedStyles", () => {
  it("inlines styles on standard elements and safely ignores elements without a style property", () => {
    const sourceParent = document.createElement("div");
    sourceParent.style.color = "rgb(32, 43, 42)";
    const sourceChildWithStyle = document.createElement("span");
    sourceChildWithStyle.style.fontSize = "16px";
    sourceParent.appendChild(sourceChildWithStyle);

    // Create an XML/custom element that has no style property
    const sourceChildWithoutStyle = document.createElementNS("http://www.w3.org/1998/Math/MathML", "annotation");
    sourceParent.appendChild(sourceChildWithoutStyle);

    const cloneParent = sourceParent.cloneNode(true) as HTMLElement;
    expect(() => inlineComputedStyles(sourceParent, cloneParent)).not.toThrow();

    // Verify styled elements received inline styles
    expect(cloneParent.style.color).toBe("rgb(32, 43, 42)");
    const clonedSpan = cloneParent.querySelector("span");
    expect(clonedSpan?.style.fontSize).toBe("16px");
  });
});

describe("formatSelectionLessonRequest", () => {
  it("cuts a formula of any length, so a selection cannot fill the request", () => {
    const huge = `x${"𝑥^2+".repeat(400_000)}`;
    const target = (id: string) => ({ target_id: id, node_id: id, kind: "math" as const, label: `${id}${huge}`, value: { latex: `${id}${huge}` },
      world_bounds: { x: 0, y: 0, width: 1, height: 1 }, overlap: 1, distance: 0, z_index: 1 });
    const targets = ["a", "b", "c", "d", "e", "f"].map(target);
    const request = formatSelectionLessonRequest(baseExplainPrompt, targets, huge);
    expect(request).toContain("…");
    expect(request.length).toBeLessThan(5_000);
    expect(request).not.toMatch(/[\ud800-\udfff]/u);
    expect(request.endsWith("目标是让我理解并会用。")).toBe(true);
    const args = JSON.stringify(buildSelectionClassificationActionArguments({ mediaPath: "/a.png", turnId: "t",
      source: { source_id: "s", document_id: "d", document_version: 1, bounds: { x: 0, y: 0, width: 1, height: 1 }, checksum: { algorithm: "sha-256", value: "0" } },
      boardContext: { boardId: "b", boardRevision: 1, targets } } as never));
    expect(args.length).toBeLessThan(20_000);
    expect(args).not.toMatch(/\\ud[89a-f]/iu);
    // One that fits is sent as written.
    expect(formatSelectionLessonRequest("再讲讲", [{ ...target("a"), label: "周长", value: { latex: "C = 2(a + b)" } }])).toContain("【周长（C = 2(a + b)）】");
  });

  const baseExplainPrompt =
    "请结合这部分内容给我上一节课。请先判断它是公式、题目、解题过程还是其他学习内容，再围绕其含义、关键知识和解题或应用方法进行讲解，目标是让我理解并会用。";

  it("returns baseQuestion unmodified when targets are empty and recognizedContent is absent", () => {
    expect(formatSelectionLessonRequest(baseExplainPrompt, [])).toBe(baseExplainPrompt);
    expect(formatSelectionLessonRequest("我还是不太懂", undefined)).toBe("我还是不太懂");
  });

  it("replaces '这部分内容' with target card label and latex value when available", () => {
    const targets = [
      {
        target_id: "node-1",
        node_id: "node-1",
        kind: "math" as const,
        label: "长方形周长公式",
        value: { latex: "C = 2(a + b)" },
        world_bounds: { x: 100, y: 100, width: 200, height: 80 },
        overlap: 1,
        distance: 0,
        z_index: 1,
      },
    ];
    const result = formatSelectionLessonRequest(baseExplainPrompt, targets);
    expect(result).toBe(
      "请结合我选中的白板内容【长方形周长公式（C = 2(a + b)）】给我上一节课。请先判断它是公式、题目、解题过程还是其他学习内容，再围绕其含义、关键知识和解题或应用方法进行讲解，目标是让我理解并会用。",
    );
  });

  it("formats target card with label only if value is absent or identical", () => {
    const targets = [
      {
        target_id: "node-2",
        node_id: "node-2",
        kind: "node" as const,
        label: "长方形面积公式",
        world_bounds: { x: 100, y: 100, width: 200, height: 80 },
        overlap: 1,
        distance: 0,
        z_index: 1,
      },
    ];
    const result = formatSelectionLessonRequest(baseExplainPrompt, targets);
    expect(result).toBe(
      "请结合我选中的白板内容【长方形面积公式】给我上一节课。请先判断它是公式、题目、解题过程还是其他学习内容，再围绕其含义、关键知识和解题或应用方法进行讲解，目标是让我理解并会用。",
    );
  });

  it("prefixes custom questions with selected board content context", () => {
    const targets = [
      {
        target_id: "node-1",
        node_id: "node-1",
        kind: "math" as const,
        label: "长方形周长公式",
        value: { latex: "C = 2(a + b)" },
        world_bounds: { x: 100, y: 100, width: 200, height: 80 },
        overlap: 1,
        distance: 0,
        z_index: 1,
      },
    ];
    const result = formatSelectionLessonRequest("我还是不太懂，再讲讲", targets);
    expect(result).toBe(
      "请结合我选中的白板内容【长方形周长公式（C = 2(a + b)）】：我还是不太懂，再讲讲",
    );
  });

  it("combines both board targets and recognizedContent when both are present", () => {
    const targets = [
      {
        target_id: "node-1",
        node_id: "node-1",
        kind: "math" as const,
        label: "长方形周长公式",
        value: { latex: "C = 2(a + b)" },
        world_bounds: { x: 100, y: 100, width: 200, height: 80 },
        overlap: 1,
        distance: 0,
        z_index: 1,
      },
    ];
    const result = formatSelectionLessonRequest(baseExplainPrompt, targets, "手写推导步骤");
    expect(result).toBe(
      "请结合我选中的白板内容【长方形周长公式（C = 2(a + b)）】及识别出的内容【手写推导步骤】给我上一节课。请先判断它是公式、题目、解题过程还是其他学习内容，再围绕其含义、关键知识和解题或应用方法进行讲解，目标是让我理解并会用。",
    );
  });

  it("writes a formula into the fixed request as it is, whatever signs it has", () => {
    // In a replacement string each "$'" would write the rest of the request again.
    const latex = "f$'(x) $& $` $$ ".repeat(40).trim();
    const targets = [{ target_id: "n", node_id: "n", kind: "node" as const, value: { latex }, world_bounds: { x: 0, y: 0, width: 1, height: 1 }, overlap: 1, distance: 0, z_index: 0 }];
    const result = formatSelectionLessonRequest(baseExplainPrompt, targets, latex);
    expect(result.length).toBeLessThan(baseExplainPrompt.length + 2 * latex.length + 60);
    expect(result.split("给我上一节课")).toHaveLength(2);
    expect(result).toContain(`识别出的内容【${latex}】`);
  });
});
