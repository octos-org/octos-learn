import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { assertExecutionSupported, COMPONENT_KIND, OLL_PLUGIN_NODE_KINDS, reduceCanonicalEvents } from "octos-lesson-language";
import { checkSandboxWidget } from "octos-lesson-language/core/sandbox-widget-check";
import { runPlaybackConformance } from "octos-lesson-language/player";

export const sha256 = data => createHash("sha256").update(data).digest("hex");
export const readJson = path => JSON.parse(readFileSync(path, "utf8"));

export function save(path, bytes, validate) {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = path + "." + randomUUID();
  try {
    writeFileSync(temporary, bytes, { mode: 0o600 });
    validate?.(temporary);
    renameSync(temporary, path);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}
export const saveJson = (path, value) => save(path, JSON.stringify(value, null, 2) + "\n");

const nativeKinds = new Set([COMPONENT_KIND, ...OLL_PLUGIN_NODE_KINDS, "plot", "geometry", "scene3d"]);

export function visualScenarios(events) {
  const scenarios = new Map();
  const native = [];
  let firstVisual;
  for (const event of events) {
    for (const beat of event.step?.beats ?? []) {
      for (const action of Object.values(beat.stage).flat()) {
        if (nativeKinds.has(action.node?.kind)) {
          firstVisual ??= action.node;
          native.push(action.node);
        }
        if (action.node?.kind === "sandbox_widget") {
          firstVisual ??= action.node;
          const widget = action.node.content;
          scenarios.set(action.node.id, { widget, states: new Set([widget.state]) });
        }
        if (action.op === "lesson.parameter.set" && action.parameter.path === "state") {
          scenarios.get(action.target.node_id)?.states.add(action.parameter.value);
        }
      }
    }
  }
  if (!firstVisual) throw new Error("Missing visual teaching node");
  return { firstVisual, widgets: [...scenarios.values()], native };
}

export function inspectLesson(bytes) {
  const events = new TextDecoder("utf8", { fatal: true }).decode(bytes)
    .split(/\r?\n/u).filter(line => line.trim()).map(line => JSON.parse(line));
  if (events[0]?.event !== "lesson.open" || events.at(-1)?.event !== "lesson.close"
    || events.some(event => event.profile !== "canonical" || event.dsl !== "octos.lesson")) {
    throw new Error("Expected complete canonical lesson JSONL");
  }
  if (!/^[a-z][a-z0-9-]{0,127}$/u.test(events[0].board?.board_id ?? "")) {
    throw new Error("Invalid CoursePack board ID");
  }
  reduceCanonicalEvents(events);
  const requirements = assertExecutionSupported(events);
  const conformance = runPlaybackConformance(events);
  const widgets = visualScenarios(events).widgets.map(({ widget }) => {
    const issues = checkSandboxWidget(widget);
    if (issues.length) throw new Error("Widget rejected: " + issues.map(issue => issue.rule).join(", "));
    return widget;
  });
  const beats = [];
  for (const event of events) {
    for (const beat of event.step?.beats ?? []) {
      const text = beat.narration?.text?.trim();
      if (text) beats.push({ beatId: beat.id, text, textSha256: sha256(text) });
    }
  }
  if (widgets.length && !requirements.requiredCapabilities.includes("node:sandbox_widget")) {
    throw new Error("Missing sandbox widget capability");
  }
  if (!beats.length || new Set(beats.map(b => b.beatId)).size !== beats.length) {
    throw new Error("Expected unique narrated beats");
  }
  return { events, requirements, conformance, widgets, beats };
}
