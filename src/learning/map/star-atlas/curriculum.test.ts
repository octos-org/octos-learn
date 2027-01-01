import { expect, it } from "vitest";
import { buildAtlas, curriculumDraft, traceRoots, placeTopics, readCurriculum, starIndex, studyPath } from "./atlas-model";
import { newBoardHref, readNewBoardDraft } from "../../new-board-href";
import cnRaw from "./cn-math.json?raw";
import intlRaw from "./marble-math.json?raw";
import syllabus from "../../../../scripts/k12-flagship/syllabus.json";
import aliases from "./legacy-topic-aliases.json";
import packs from "./cn-math-course-packs.json";
import historyPacks from "../topic-course-packs.json";
import type { LearningMapTopic } from "../../history/history-api";
import { frameCone, framePath, grade, layoutCone, orbit, projector } from "./cone-layout";
import { textbook } from "./textbook";
import { courseStars } from "./course-marks";

const cn = readCurriculum(cnRaw), intl = readCurriculum(intlRaw);

it("round-trips all 1,308 CN and Marble teacher prompts through new board draft consumption", () => {
  const drafts = [cn, intl].flatMap(atlas => {
    const { id, nodes } = atlas.curriculum!;
    return nodes.map(node => {
      const draft = curriculumDraft(id, node);
      expect(draft).toContain(node.task);
      return draft;
    });
  });
  expect(drafts).toHaveLength(1308);
  for (const draft of drafts) {
    const { search } = new URL(newBoardHref(draft), location.origin);
    expect(readNewBoardDraft(search)).toBe(draft);
  }
});

it("accepts 2,048 characters and rejects oversized drafts on both sides of the board link", () => {
  const limit = "a".repeat(2048);
  expect(readNewBoardDraft(new URL(newBoardHref(limit), location.origin).search)).toBe(limit);
  expect(newBoardHref(limit + "b")).toBe("/board?new-board=1");
  expect(readNewBoardDraft("?new-board=1&draft=" + limit + "b")).toBeUndefined();
});

it("keeps every root and unlock clear of the desktop card and mobile sheet", () => {
  for (const atlas of [cn, intl]) {
    const cone = layoutCone(atlas);
    for (const [width,height,inset] of [[1280,656,72], [556,560,0], [390,500,0]]) {
      const outside = atlas.stars.filter((_,i) => {
        const ids = [...traceRoots(atlas,i).active];
        const camera = framePath(cone,{ width,height,inset },ids,7,i);
        const project = projector(camera);
        return ids.some(j => {
          const { x,y } = project(cone.points[j]);
          return x < 1 || x > (width > 680 ? width-390 : width) || y < 1 || y > (width > 680 ? height-inset : height/2-20);
        });
      });
      expect(outside).toEqual([]);
    }
  }
});

it("projects a reproducible, upright cone with roots at the apex and degree-weighted hubs", () => {
  for (const atlas of [cn,intl]) {
    const cone = layoutCone(atlas);
    expect(cone).toEqual(layoutCone(atlas));
    const points = cone.points;
    expect(points.filter(p => !p.y).map(p => p.i)).toEqual(atlas.prerequisites.flatMap((a,i) => a.length ? [] : [i]));
    expect(points.every(p => Number.isFinite(p.x+p.y+p.z) && p.y >= 0 && p.y <= 1000)).toBe(true);
    const near = points.filter(p => p.y < 150), far = points.filter(p => p.y > 800);
    const radius = (ps: typeof points) => Math.max(...ps.map(p => Math.hypot(p.x,p.z)));
    expect(radius(far)).toBeGreaterThan(radius(near)*3);
    expect(points.some(p => p.weight === 1 && atlas.leadsTo[p.i].length > 4)).toBe(true);
    const frame = { width:1280, height:656, inset:72 };
    const camera = frameCone(cone,frame,false), project = projector(camera);
    expect(frameCone(cone,frame,true).scale).toBeGreaterThan(camera.scale);
    const star = { x:100,y:500,z:280 };
    expect(project(star).x).toBeGreaterThan(project({...star,z:-280}).x);
    expect(projector(orbit(camera,Math.PI*2/.007,0))(star).x).toBeCloseTo(project(star).x);
    for (const dy of [-5000,5000]) {
      const tilted = projector(orbit(camera,170,dy));
      expect(tilted({ ...star,y:1000 }).y).toBeLessThan(tilted({ ...star,y:0 }).y);
    }
  }
});

it("orders Chinese semesters and high school volumes and retains Marble age bands", () => {
  const cnGrade = (book: string) => grade({...cn.curriculum!.nodes[0],book});
  expect(["一上","一下","六下","七上","九下","必修第一册","必修第二册","选择性必修第一册","选择性必修第二册","选择性必修第三册"].map(cnGrade))
    .toEqual([1,1.5,6.5,7,9.5,10,10.5,11,11.5,12]);
  expect(intl.stars.filter(s => !s.ring)).toHaveLength(134);
  expect(intl.curriculum!.nodes.every(n => grade(n) >= 3 && grade(n) <= 15)).toBe(true);
});

it("shows confirmed textbook references and omits internal review notes everywhere", () => {
  const nodes = cn.curriculum!.nodes;
  for (const n of nodes) {
    const ref = textbook(n);
    expect(ref.book + ref.locator).not.toMatch(/待核|核见|复核|候选|首教|预览|待确认|仅见|仅复习|自设|自拟|图谱设计/);
    expect(ref.locator).toBeTruthy();
  }
  expect(textbook(nodes[cn.byId.get("CNM-ATRI")!])).toEqual({book:"五上",locator:"6·多边形的面积"});
  expect(textbook(nodes[cn.byId.get("CNM-TSUM")!]).locator).toContain("总复习");
});

it("follows the complete triangle area lineage to the foundations", () => {
  const trace = traceRoots(cn, cn.byId.get("CNM-ATRI")!);
  expect(trace.ancestors.size).toBe(23);
  expect(trace.next.size).toBe(5);
  expect(trace.roots.size).toBe(3);
  expect([...trace.roots].every(i => !cn.prerequisites[i].length)).toBe(true);
  expect([...trace.ancestors].every(i => cn.prerequisites[i].every(j => trace.ancestors.has(j)))).toBe(true);
});

it("keeps the two graphs and their records independent", () => {
  const original = buildAtlas();
  for (const [atlas, n, edges] of [[cn, 794, 1631], [intl, 514, 1177]] as const) {
    expect(atlas.byId.size).toBe(n);
    expect(atlas.curriculum?.links.size).toBe(edges);
    expect(atlas.stars.every(s => !original.byId.has(s.id) && Number.isFinite(s.x + s.y))).toBe(true);
    expect(courseStars(atlas).size).toBe(atlas === cn ? Object.keys(packs).length : 0);
    expect(atlas.edges.every(([a,b]) => atlas.prerequisites[b].includes(a) && atlas.leadsTo[a].includes(b))).toBe(true);
  }
  expect(cn.rings.map((_,r) => cn.stars.filter(s => s.ring === r).length)).toEqual([264,291,239]);
  expect(courseStars(original).size).toBeGreaterThan(0);
});

it("distinguishes placements, review-only references and unconfirmed locations", () => {
  const nodes = cn.curriculum!.nodes;
  expect(nodes[cn.byId.get("CNM-ATRI")!].book).toBe("五上");
  expect(nodes[cn.byId.get("CNM-TSUM")!].book).toContain("仅复习或应用");
  expect(nodes.filter(n => n.book?.includes("仅复习或应用"))).toHaveLength(6);
  expect(nodes.filter(n => n.book === "册次待核" || n.book === "跨册或自设")).toHaveLength(20);
});

it("follows two steps in both directions without picking up siblings", () => {
  const atlas = buildAtlas({ domains:["A"], rings:[100], topics:Array.from({length:6}, (_,i) => [String(i),0,0,i,i]),
    edges:[[0,1],[1,2],[2,3],[3,4],[1,5]] });
  const path = studyPath(atlas,2);
  expect([...path.earlier]).toEqual([0]);
  expect([...path.later]).toEqual([4]);
  expect(path.direct).toEqual(new Set([1,2,3]));
});

it("maps each flagship exactly once and marks only those CN stars", () => {
  const mapped = Object.values(packs).flat();
  expect(Object.keys(packs)).toHaveLength(59);
  expect(mapped).toHaveLength(66);
  expect(new Set(mapped).size).toBe(66);
  expect(mapped.sort()).toEqual(syllabus.map(p => p.packId).sort());
  const marks = courseStars(cn);
  for (const [id, lessons] of Object.entries(packs)) {
    expect(id).toMatch(/^CNM-/);
    expect(cn.byId.has(id)).toBe(true);
    expect(lessons.length).toBeGreaterThan(0);
    expect(marks.get(cn.byId.get(id)!)?.packId).toBe(lessons[0]);
  }
});

it("bridges all history IDs and puts each course's earned evidence on its own star", () => {
  expect(Object.keys(aliases).sort()).toEqual(buildAtlas().stars.map(star => star.id).sort());
  for (const [id, target] of Object.entries(aliases)) {
    expect(cn.byId.has(target)).toBe(true);
    expect(starIndex(cn, id)).toBe(cn.byId.get(target));
    expect(starIndex(intl, id)).toBeUndefined();
  }
  for (const [id, pack] of Object.entries(historyPacks.packs)) {
    const target = aliases[id as keyof typeof aliases];
    expect(packs[target as keyof typeof packs]).toContain(pack);
  }
});

it("keeps the strongest evidence on a shared star, independent of history order", () => {
  const record = (topic_id: string, state: LearningMapTopic["state"]): LearningMapTopic => ({
    topic_id, state, subject: "Mathematics", domain: "Geometry", name: topic_id,
    evidence: { runs: 1, played_beats: 2, days: ["2026-12-01"], task_attempts: 0,
      assisted_successes: 0, unassisted_successes: 0, first_at: null, last_at: null },
  });
  const earned = record("cn:math:g5:polygon", "did-it");
  const started = record("cn:math:g5:sliding-curtain", "explored");
  const marble = record(intl.stars[0].id, "practising");
  for (const rows of [[earned, started, marble], [marble, started, earned]]) {
    const placed = placeTopics(cn, rows);
    const index = cn.byId.get("CNM-ATRI")!;
    expect(placed.lit.get(index)).toBe(earned);
    expect(placed.records.get(index)).toHaveLength(2);
    expect(placed.elsewhere).toEqual([marble]);
    expect([...placeTopics(intl, rows).lit.values()]).toEqual([marble]);
  }
});
