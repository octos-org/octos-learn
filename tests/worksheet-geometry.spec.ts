import { readFileSync } from "node:fs";
import { test, expect } from "@playwright/test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { build, instances, QUESTIONS } from "../services/learning-history/worksheet-bank/index.mjs";
import { publicWorksheet } from "../services/learning-history/worksheet-packs.mjs";
import { WorksheetPagePrompt } from "../src/learning/worksheet/worksheet-diagram";
import type { WorksheetItem } from "../src/learning/worksheet/worksheet-contract";

test("every geometry diagram and its labels fit the 960×540 TV row at 1× and 4×", async ({ page }) => {
  const families = QUESTIONS.filter(f => f.topic === "geometry");
  expect(families).toHaveLength(14);
  const rows = families.flatMap(family => instances(family).map(instance => {
    const { items: [item] } = publicWorksheet({ questions: [build(family, instance)] }, {});
    return renderToStaticMarkup(createElement("div", { className: "learning-worksheet-cell", id: instance.instance_id },
      createElement("article", { className: "is-wide" }, createElement(WorksheetPagePrompt, { item: item as WorksheetItem, label: "20" }))));
  }));
  await page.setContent(`<!doctype html><html lang="zh-CN"><body><main>${rows.join("")}</main></body></html>`);
  await page.addStyleTag({ content: readFileSync("src/learning/worksheet/worksheet.css", "utf8") + `
    body { margin: 0; font-family: sans-serif; }
    main { transform-origin: top left; }
    .learning-worksheet-cell { position: relative; width: 936px; height: 193px; }
  ` });
  for (const scale of [1, 4]) {
    await page.setViewportSize({ width: 960 * scale, height: 540 * scale });
    const failures = await page.evaluate(async scale => {
      document.querySelector("main")!.style.transform = `scale(${scale})`;
      await document.fonts.ready;
      return [...document.querySelectorAll(".learning-worksheet-cell")].filter(row => {
        const prompt = row.querySelector<HTMLElement>(".learning-worksheet-prompt")!;
        const svg = prompt.querySelector("svg");
        if (!svg || prompt.scrollHeight > prompt.clientHeight || prompt.scrollWidth > prompt.clientWidth) return true;
        const area = prompt.getBoundingClientRect(), drawing = svg.getBoundingClientRect();
        const inside = (a: DOMRect, b: DOMRect) => a.left >= b.left - .1 && a.top >= b.top - .1 && a.right <= b.right + .1 && a.bottom <= b.bottom + .1;
        return area.width !== 322 * scale || area.height !== 146 * scale || drawing.height < 95 * scale || !inside(drawing, area)
          || ["b", "span"].some(tag => {
            const box = prompt.querySelector(tag)!.getBoundingClientRect();
            return !inside(box, area) || box.bottom > drawing.top;
          }) || !inside(DOMRect.fromRect(svg.getBBox()), DOMRect.fromRect(svg.viewBox.baseVal));
      }).map(row => row.id);
    }, scale);
    expect(failures).toEqual([]);
  }
});
