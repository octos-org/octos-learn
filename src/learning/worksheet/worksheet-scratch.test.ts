import { afterEach, describe, expect, it, vi } from "vitest";
import { withLocale } from "@/i18n";
import { worksheetCanvas } from "@/test/worksheet-canvas";
import * as memory from "../release-canvas";
import { planScratchDiagnosis, renderScratchDiagnosis } from "./worksheet-composite";
import { inkFixture, pagedFixture, worksheetFixture } from "./worksheet-fixture";
import { worksheetLessonContext } from "./worksheet-lesson";

describe("worksheet scratch diagnosis", () => {
  afterEach(() => {
    Reflect.deleteProperty(SVGElement.prototype, "getBBox");
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("does no measurement or rendering for answer-only ink, another item or a choice without a scratch box", () => {
    const sheet = worksheetFixture(), ink = inkFixture(["1", "b", "answer"], ["2", "a", "scratch"]);
    const create = vi.spyOn(document, "createElementNS");
    for (const id of ["b", "a", "missing"]) expect(renderScratchDiagnosis(sheet, ink, id)).toBeNull();
    expect(create).not.toHaveBeenCalled();
  });

  it("renders only the scratch panel for a paged choice, even with stray answer ink", async () => {
    const { context } = worksheetCanvas();
    const ink = inkFixture(["1", "q1", "scratch"], ["2", "q1", "answer"], ["3", "q2", "scratch"]);
    expect(await renderScratchDiagnosis(pagedFixture(), ink, "q1")).toBeInstanceOf(File);
    expect(context.fillText.mock.calls.map(([label]) => label)).toEqual(["草稿区"]);
    expect(context.stroke.mock.calls.filter(([path]) => path)).toHaveLength(1);
  });

  it("keeps all and only this item's scratch strokes when its answer is empty", () => {
    const ink = inkFixture(["1", "b", "scratch"], ["2", "a", "answer"], ["3", "a", "scratch"], ["4", "b", "scratch"]);
    const plan = planScratchDiagnosis(worksheetFixture(), ink, "b", () => null)!;
    expect(plan.cells).toHaveLength(1);
    expect(plan.cells[0].label).toBe("草稿区");
    expect(plan.cells[0].crop.strokes.map((stroke) => stroke.stroke_id)).toEqual(["1", "4"]);
    expect(plan.cells[0].crop.source).toEqual({ x: 400, y: 420, width: 540, height: 300 });
    expect(plan.scale).toBe(2);
  });

  it("grows both panels independently, preserving the row divider in worksheet coordinates", () => {
    const ink = inkFixture(["1", "q2", "answer"], ["2", "q2", "scratch"], ["3", "w1", "answer"]);
    const measure = vi.fn().mockReturnValueOnce({ x: 590, y: 890, width: 400, height: 200 })
      .mockReturnValueOnce({ x: 320, y: 930, width: 80, height: 180 });
    const plan = withLocale("en-US", () => planScratchDiagnosis(pagedFixture(), ink, "q2", measure))!;
    expect(plan.cells.map((cell) => cell.label)).toEqual(["Scratch", "Answer"]);
    const [scratch, answer] = plan.cells;
    expect(scratch.crop).toMatchObject({ source: { x: 590, y: 890, width: 400, height: 200 }, dividers: [], strokes: [ink.strokes[1]] });
    expect(answer.crop).toMatchObject({ source: { x: 320, y: 897, width: 270, height: 213 }, dividers: [470], strokes: [ink.strokes[0]] });
    expect(scratch.frame.y + scratch.frame.height).toBeLessThan(answer.frame.y);
    for (const { image, label_box, frame } of plan.cells) {
      expect(label_box.y + label_box.height).toBeLessThan(image.y);
      expect(image.x + image.width).toBeLessThan(frame.x + frame.width);
      expect(frame.y + frame.height).toBeLessThan(plan.height);
    }
  });

  it.each([[0, 0], [99999.5, 1], [1, 99999.5], [1200.4, 700.8]])("bounds %s by %s panels safely", (width, height) => {
    const sheet = worksheetFixture(), item = sheet.items[1];
    if (item.kind === "choice") throw new Error("Expected a written item");
    item.scratch_bbox = item.answer_bbox = { x: 0, y: 0, width, height };
    const plan = planScratchDiagnosis(sheet, inkFixture(["1", "b", "answer"], ["2", "b", "scratch"]), "b", () => null)!;
    expect(plan.scale).toBeGreaterThan(0);
    expect(plan.scale).toBeLessThanOrEqual(2);
    expect(Math.max(plan.width, plan.height)).toBeLessThanOrEqual(1280);
    for (const { image } of plan.cells) {
      expect(Math.min(image.width, image.height)).toBeGreaterThanOrEqual(1);
      expect(image.x + image.width).toBeLessThan(plan.width);
      expect(image.y + image.height).toBeLessThan(plan.height);
    }
  });

  it("draws a white PNG with headers, borders and a divider below the header, then releases the canvas", async () => {
    const { context, bounds, encode } = worksheetCanvas();
    const release = vi.spyOn(memory, "releaseCanvas");
    bounds.mockReturnValueOnce({ x: 600, y: 900, width: 5, height: 5 }).mockReturnValueOnce({ x: 350, y: 900, width: 5, height: 5 });
    const ink = inkFixture(["1", "q2", "scratch"], ["2", "q2", "answer"]);
    const file = await renderScratchDiagnosis(pagedFixture(), ink, "q2");
    expect(file).toBeInstanceOf(File);
    expect(file?.type).toBe("image/png");
    expect(file?.name).toMatch(/^worksheet-scratch-.*\.png$/);
    expect(context.fillRect).toHaveBeenCalledOnce();
    expect(context.strokeRect).toHaveBeenCalledTimes(2);
    expect(context.fillText.mock.calls.map(([label]) => label)).toEqual(["草稿区", "作答区"]);
    const [left, top] = context.rect.mock.calls[1];
    expect(context.moveTo.mock.calls[2][0]).toBe(left + (470 - 348) * 2);
    expect(context.moveTo.mock.calls[2][1]).toBeGreaterThan(context.fillText.mock.calls[1][2]);
    expect(context.moveTo.mock.calls[2][1]).toBeLessThan(top);
    expect(context.stroke.mock.calls.filter(([path]) => path)).toHaveLength(2);
    expect(encode).toHaveBeenCalledWith(expect.any(Function), "image/png");
    expect(release).toHaveBeenCalledOnce();
    expect(release.mock.calls[0][0]).toMatchObject({ width: 0, height: 0 });
    expect(release.mock.invocationCallOrder[0]).toBeGreaterThan(encode.mock.invocationCallOrder[0]);
  });

  it.each(["draw", "encode"])("releases the canvas on a %s failure", async (failure) => {
    const { context, encode } = worksheetCanvas();
    const release = vi.spyOn(memory, "releaseCanvas");
    if (failure === "draw") context.stroke.mockImplementation(() => { throw new Error("Draw failed"); });
    else encode.mockImplementationOnce((done) => done(null));
    await expect(renderScratchDiagnosis(worksheetFixture(), inkFixture(["1", "b", "scratch"]), "b")).rejects.toThrow();
    expect(release).toHaveBeenCalledOnce();
    expect(release.mock.calls[0][0]).toMatchObject({ width: 0, height: 0 });
  });

  it.each([
    ["incorrect", "具体哪一步", "exact step"],
    ["correct", "验算", "shortcut"],
    ["unanswered", "一步步", "step by step"],
    ["unclear", "一步步", "step by step"],
  ] as const)("only describes an attached image for %s when sent", (status, chinese, english) => {
    const item = worksheetFixture().items[1];
    const result = { item_id: "b", status, revision: 1, explanation: "hidden answer" };
    const plain = worksheetLessonContext(item, result, {});
    expect(worksheetLessonContext(item, result, {}, { hasScratchImage: false })).toBe(plain);
    expect(plain).not.toMatch(/附图|草稿/);
    const attached = () => worksheetLessonContext(item, result, {}, { hasScratchImage: true });
    expect(attached()).toContain("附图");
    expect(attached()).toContain(chinese);
    expect(attached()).not.toContain("hidden answer");
    expect(withLocale("en-US", attached)).toContain(english);
  });
});
