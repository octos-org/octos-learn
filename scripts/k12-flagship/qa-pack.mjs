import { join } from "node:path";
import { chromium } from "playwright";
import { SANDBOX_WIDGET_LIMITS, readSandboxWidgetMessage, sandboxWidgetStateMessage } from "octos-lesson-language";
import { prepareSandboxWidget } from "octos-lesson-language/core/sandbox-widget-check";
import { save, saveJson } from "./lesson.mjs";

export function launchReviewBrowser() {
  // The build process may also hold generation and narration credentials.
  const allowed = ["PATH", "HOME", "TMPDIR", "TMP", "TEMP", "LANG", "LC_ALL", "SystemRoot", "USERPROFILE"];
  const env = Object.fromEntries(allowed.filter(key => process.env[key] !== undefined).map(key => [key, process.env[key]]));
  return chromium.launch({ env });
}

export function monitor(page) {
  const errors = [];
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

function widgetScenarios(events) {
  const scenarios = new Map();
  for (const event of events) {
    for (const beat of event.step?.beats ?? []) {
      for (const action of Object.values(beat.stage).flat()) {
        if (action.node?.kind === "sandbox_widget") {
          const widget = action.node.content;
          scenarios.set(action.node.id, { widget, states: new Set([widget.state]) });
        }
        if (action.op === "lesson.parameter.set" && action.parameter.path === "state") {
          scenarios.get(action.target.node_id)?.states.add(action.parameter.value);
        }
      }
    }
  }
  if (!scenarios.size) throw new Error("Missing widget creation in lesson");
  return [...scenarios.values()];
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

export async function reviewWidgets(lesson, review, id) {
  const browser = await launchReviewBrowser();
  const report = { widgets: [], errors: [] };
  try {
    const page = await browser.newPage({ viewport: { width: 480, height: 362 }, deviceScaleFactor: 2 });
    report.errors = monitor(page);
    await page.route("**/*", route => route.abort());
    for (const [index, { widget, states }] of widgetScenarios(lesson.events).entries()) {
      const { srcdoc, reason } = await prepareSandboxWidget(widget);
      if (!srcdoc) throw new Error(reason);
      for (const height of [362, 313]) {
        await page.setViewportSize({ width: 480, height });
        const { frame, send } = await startWidget(page, srcdoc, widget, report.errors);
        const initial = await geometry(frame);
        const movement = await drag(page, frame);
        const moved = await geometry(frame);
        const entry = { index, initial, movement, moved };
        report.widgets.push(entry);
        if (index === 0 && height === 313) {
          const png = await page.screenshot();
          save(join(review, id + ".png"), png);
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
  } finally {
    await browser.close();
    saveJson(join(review, id + ".json"), report);
  }
}
