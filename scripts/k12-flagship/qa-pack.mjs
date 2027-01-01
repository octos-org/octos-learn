import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { SANDBOX_WIDGET_LIMITS, readSandboxWidgetMessage, sandboxWidgetStateMessage } from "octos-lesson-language";
import { prepareSandboxWidget } from "octos-lesson-language/core/sandbox-widget-check";
import { HeadlessLessonPlayer } from "octos-lesson-language/player";
import { save, saveJson, visualScenarios } from "./lesson.mjs";

export function launchReviewBrowser() {
  // The build process may also hold generation and narration credentials.
  const allowed = ["PATH", "HOME", "TMPDIR", "TMP", "TEMP", "LANG", "LC_ALL", "SystemRoot", "USERPROFILE"];
  const env = Object.fromEntries(allowed.filter(key => process.env[key] !== undefined).map(key => [key, process.env[key]]));
  return chromium.launch({ env });
}

export function monitor(page, errors = []) {
  page.on("pageerror", e => errors.push(e.name));
  page.on("console", m => {
    if (m.type() === "error" || /content[- ]security[- ]policy/iu.test(m.text())) errors.push(m.text().slice(0, 180));
  });
  return errors;
}

function picture(frame, geometryOnly = false) {
  return frame.locator("body").evaluate((body, geometryOnly) => {
    // Compare rendered geometry relative to the SVG. Changing an HTML label
    // can move the entire viewport, and arbitrary attributes need not paint.
    const round = n => Math.round(n * 100) / 100;
    const elements = body.querySelectorAll("svg :is(g, path, circle, ellipse, line, rect, polygon, polyline, use, text)");
    const shapes = [];
    for (const el of elements) {
      if (el.closest("defs") || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      const bounds = el.ownerSVGElement.getBoundingClientRect();
      const rect = el.getBoundingClientRect();
      if (!rect.width && !rect.height) continue;
      const box = el.getBBox();
      const style = getComputedStyle(el);
      // Paths, points and labels can change inside an unchanged bounding box.
      let detail;
      if (el.localName === "path") detail = style.d;
      if (el.localName === "text") detail = el.textContent.trim().replace(/\s+/gu, " ");
      if (el.localName === "line") detail = [el.x1, el.y1, el.x2, el.y2].map(v => round(v.animVal.value));
      if (el.animatedPoints) detail = Array.from(el.animatedPoints, p => [round(p.x), round(p.y)]);
      const dash = style.stroke !== "none" && style.strokeDasharray !== "none" ? style.strokeDashoffset : null;
      shapes.push([el.localName, [rect.left - bounds.left, rect.top - bounds.top, rect.width, rect.height,
        box.x, box.y, box.width, box.height].map(round), style.transform, style.opacity, dash, detail]);
    }
    return JSON.stringify(geometryOnly ? shapes : [body.innerText, shapes]);
  }, geometryOnly);
}

export async function drag(page, frame) {
  const slider = frame.locator('input[type="range"]:visible').first();
  await slider.waitFor({ timeout: 8000 });
  const { value, fraction } = await slider.evaluate(el => ({
    value: el.value, fraction: (+el.value - +el.min) / (+(el.max || 100) - +el.min),
  }));
  const box = await slider.boundingBox();
  const y = box.y + box.height / 2;
  const start = box.x + 8 + fraction * (box.width - 16);
  const target = box.x + box.width * (fraction < 0.5 ? 0.68 : 0.32);
  const before = await picture(frame);
  await page.mouse.move(start, y);
  await page.mouse.down();
  await page.mouse.move(target, y, { steps: 12 });
  await page.mouse.up();
  const after = await slider.inputValue();
  if (value === after || before === await picture(frame)) throw new Error("Direct slider drag did not update widget");
  return { from: value, to: after };
}

async function clickChoice(page, frame, states, send) {
  // Some lessons unlock choices only once the teacher finishes a particular scene.
  // Probe states actually used by the lesson, not every state declared by the widget.
  for (const state of states) {
    await send({ state, progress: 1 });
    const choices = frame.locator('button:enabled:visible, input[type="button"]:enabled:visible');
    for (const button of await choices.all()) {
      if (!await button.evaluate(el => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }))) continue;
      const label = await button.evaluate(el => el.textContent.trim() || el.value || el.id);
      // A change to the button itself or a status message is not a math interaction.
      const before = await picture(frame, true);
      await button.click({ timeout: 2000 });
      // Wait in the host page because the OLL sandbox removes Promise.
      await page.evaluate(() => new Promise(resolve =>
        requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const after = await picture(frame, true);
      if (after !== before && after !== "[]") return { state, button: label };
    }
  }
  throw new Error("No visible enabled choice changed the diagram in a reachable widget state");
}

// Bundle once per batch, in memory, with fonts inlined and no dev server or app env.
let nativeBundle;
async function bundleNativeReview() {
  const { build } = await import("vite");
  const [{ output }] = await build({
    configFile: false, envFile: false, publicDir: false, logLevel: "error",
    build: {
      write: false, minify: false, target: "esnext",
      lib: { entry: fileURLToPath(new URL("./native-review.mjs", import.meta.url)), name: "nativeReview", formats: ["iife"] },
    },
  });
  return {
    code: output.find(file => file.type === "chunk").code,
    css: output.find(file => file.fileName.endsWith(".css")).source,
  };
}

async function reviewNative(browser, events, { nativeComponents, errors }, screenshot) {
  const entries = new Map(nativeComponents.map(entry => [entry.id, entry]));
  const { code, css } = await (nativeBundle ??= bundleNativeReview());
  const page = await browser.newPage();
  monitor(page, errors);
  try {
    await page.route("**/*", route => route.abort());
    await page.setContent('<!DOCTYPE html><main style="position:fixed;inset:0"></main>');
    await page.addStyleTag({ content: css + "\n* { transition:none!important; animation:none!important }" });
    await page.addScriptTag({ content: code });
    // Inspect each visual change before a later beat can hide or replace it.
    const player = new HeadlessLessonPlayer(events);
    for (let frame; (frame = player.advance());) {
      const action = frame.operation.action;
      if (!action?.node && action?.op !== "lesson.parameter.set" && action?.op !== "board.revise") continue;
      const id = action.node?.id ?? action.target.node_id;
      const entry = entries.get(id);
      if (!entry) continue;
      for (const [width, height] of [[960, 600], [480, 362]]) {
        await page.setViewportSize({ width, height });
        const render = await page.evaluate(input => window.nativeReview.inspectCard(input), { board: frame.projection.board, id });
        entry.renders.push(render);
        if (errors.length) throw new Error("Browser errors during native review of " + id);
        if (screenshot) {
          save(screenshot, await page.screenshot());
          screenshot = undefined;
        }
      }
    }
    for (const entry of nativeComponents) {
      if (!entry.renders.length) throw new Error("Unreviewed native card " + entry.id);
    }
  } finally {
    await page.close();
  }
}

async function sendState(page, message) {
  await page.evaluate(async state => {
    document.querySelector("iframe").contentWindow.postMessage(state, "*");
    // OLL has no state acknowledgement. Allow the message handler, error
    // reports and a full paint to finish before inspecting the widget.
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }, message);
}

async function startWidget(page, srcdoc, widget, errors) {
  const ready = await page.evaluate(({ srcdoc, timeout }) => new Promise((resolve, reject) => {
    const frame = document.createElement("iframe");
    frame.sandbox = "allow-scripts";
    frame.style.cssText = "position:fixed;inset:0;width:100%;height:100%;border:0";
    window.playMessages = [];
    const timer = setTimeout(() => reject(new Error("Timed out waiting for oll:ready")), timeout);
    window.onmessage = event => {
      if (event.source !== frame.contentWindow || event.origin !== "null") return;
      const data = event.data;
      if (data?.type === "oll:ready") {
        clearTimeout(timer);
        resolve(data);
      }
      if (data?.type === "oll:play") window.playMessages.push(data);
      if (data?.type === "oll:error") {
        console.error("Widget reported an error");
        reject(new Error("Widget failed before oll:ready"));
      }
    };
    frame.srcdoc = srcdoc;
    document.body.replaceChildren(frame);
  }), { srcdoc, timeout: SANDBOX_WIDGET_LIMITS.readyMs });
  if (readSandboxWidgetMessage(ready)?.type !== "oll:ready") throw new Error("Invalid oll:ready");
  let seq = 0;
  const send = content => sendState(page, sandboxWidgetStateMessage(++seq, content));
  const frame = page.frameLocator("iframe");
  // A widget can already show its initial state before the first message.
  // Repeating it must leave the drawing, labels and sliders unchanged.
  const renderInitial = async () => {
    await send(widget);
    if (errors.length) throw new Error("Widget failed on initial oll:state");
    const values = await frame.locator("body").evaluate(body =>
      [...body.querySelectorAll('input[type="range"]')].map(input => input.value));
    return JSON.stringify([await picture(frame), values]);
  };
  const initial = await renderInitial();
  if (initial !== await renderInitial()) throw new Error("Inconsistent initial oll:state response");
  return { frame, send };
}

async function probeProgress(frame, states, send) {
  const animated = [];
  for (const state of states) {
    const pictures = [];
    for (const progress of [0, 0.5, 1]) {
      await send({ state, progress });
      if ((await geometry(frame)).clipped) throw new Error("Widget layout clipped at progress " + progress);
      pictures.push(await picture(frame, true));
    }
    const [start, middle, end] = pictures;
    if (start !== middle && middle !== end) animated.push(state);
  }
  return animated;
}

async function probePlay(page, frame) {
  // OLL only permits literal postMessage fields. Scan the actual script so
  // comments and escaped literals do not change whether a click is required.
  const { default: ts } = await import("typescript");
  const code = await frame.locator("body script").textContent();
  const script = ts.createSourceFile("widget.js", code, ts.ScriptTarget.ES2022);
  function declaresPlay(node) {
    return (ts.isStringLiteral(node) && node.text === "oll:play") || ts.forEachChild(node, declaresPlay);
  }
  if (!declaresPlay(script)) return;
  await page.evaluate(() => { window.playMessages = []; });
  const buttons = frame.locator('button:enabled:visible, input[type="button"]:enabled:visible');
  for (const button of await buttons.all()) {
    if (!await button.evaluate(el => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }))) continue;
    await button.click({ timeout: 2000 });
    const messages = await page.evaluate(async () => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return window.playMessages;
    });
    if (messages.length && messages.every(message => readSandboxWidgetMessage(message)?.type === "oll:play")) return;
  }
  throw new Error("No visible widget button posted a valid oll:play message");
}

async function geometry(frame) {
  return frame.locator("body").evaluate(body => {
    const labels = [...body.querySelectorAll("svg text")].filter(el => {
      const style = getComputedStyle(el);
      return style.visibility === "visible" && style.opacity !== "0" && el.getBoundingClientRect().width;
    });
    const overlaps = [];
    for (const [i, el] of labels.entries()) {
      const a = el.getBoundingClientRect();
      for (const other of labels.slice(i + 1)) {
        const b = other.getBoundingClientRect();
        if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1
          && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) {
          overlaps.push([el.textContent, other.textContent]);
        }
      }
    }
    const clipped = Math.max(document.documentElement.scrollHeight, body.scrollHeight) > innerHeight + 1
      || Math.max(document.documentElement.scrollWidth, body.scrollWidth) > document.documentElement.clientWidth
      || [...body.querySelectorAll("input,button,svg")].some(el => {
        const { top, bottom, left, right } = el.getBoundingClientRect();
        return top < -1 || bottom > innerHeight + 1 || left < -1 || right > innerWidth + 1;
      })
      || [...body.querySelectorAll("svg > :not(defs)")].some(el => {
        if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return false;
        const bounds = el.ownerSVGElement.getBoundingClientRect();
        const { top, bottom, left, right } = el.getBoundingClientRect();
        return left < bounds.left - 1 || right > bounds.right + 1
          || top < bounds.top - 1 || bottom > bounds.bottom + 1;
      });
    const artifacts = body.innerText.match(/\d+\.\d{9,}|NaN|Infinity|undefined/gu) ?? [];
    return { width: innerWidth, height: innerHeight, clipped, artifacts, overlaps };
  });
}

async function reviewSandboxWidgets(browser, widgets, report, screenshot) {
  const page = await browser.newPage({ viewport: { width: 480, height: 362 }, deviceScaleFactor: 2 });
  monitor(page, report.errors);
  await page.route("**/*", route => route.abort());
  for (const [index, { widget, states }] of widgets.entries()) {
    const { srcdoc, reason } = await prepareSandboxWidget(widget);
    if (!srcdoc) throw new Error(reason);
    for (const height of [362, 313]) {
      await page.setViewportSize({ width: 480, height });
      const { frame, send } = await startWidget(page, srcdoc, widget, report.errors);
      const initial = await geometry(frame);
      // A hidden or broken slider must still fail the original drag check.
      const movement = await frame.locator('input[type="range"]').count()
        ? await drag(page, frame) : await clickChoice(page, frame, states, send);
      const moved = await geometry(frame);
      const entry = { index, initial, movement, moved };
      report.widgets.push(entry);
      if (index === 0 && height === 313) {
        const png = await page.screenshot();
        save(screenshot, png);
      }
      if ([initial, moved].some(state => state.width !== 480 || state.height !== height
        || state.clipped || state.artifacts.length)) throw new Error("Widget layout or number formatting failed");
      entry.reachableStates = [...states];
      await probePlay(page, frame);
      entry.progressAnimatedStates = await probeProgress(frame, states, send);
      if (report.errors.length) throw new Error("Browser errors during widget review");
      if (!entry.progressAnimatedStates.length) {
        throw new Error("Widget ignored host progress (0 -> 0.5 -> 1): no reachable SVG animation at the midpoint");
      }
    }
  }
  await page.close();
}

export async function reviewWidgets(lesson, review, id) {
  const { widgets, native } = visualScenarios(lesson.events);
  const nativeComponents = native.map(({ id, kind, content }) => ({
    id, kind, component: content.component, renders: [],
  }));
  const browser = await launchReviewBrowser();
  const report = { widgets: [], nativeComponents, errors: [] };
  try {
    const screenshot = join(review, id + ".png");
    if (widgets.length) await reviewSandboxWidgets(browser, widgets, report, screenshot);
    if (native.length) await reviewNative(browser, lesson.events, report, widgets.length ? undefined : screenshot);
    if (report.errors.length) throw new Error("Browser errors during lesson review");
  } catch (error) {
    if (!report.errors.length) report.errors.push(error.message);
    throw error;
  } finally {
    await browser.close();
    saveJson(join(review, id + ".json"), report);
  }
}
