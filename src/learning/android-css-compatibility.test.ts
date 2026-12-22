import { globSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

import {
  addLegacySupportsForSrgbColorMixes,
  downlevelOklchColors,
  downlevelOllBoardScope,
  downlevelSrgbColorMixes,
} from "../../build/android-legacy-css";

describe("Android legacy CSS colors", () => {
  it("replaces authored sRGB color mixes with dynamic legacy colors", () => {
    const source = `
      .card {
        background: color-mix(in srgb, var(--color-surface) 82%, white 18%);
        border: 1px solid color-mix(in srgb, var(--color-border) 80%, var(--color-accent) 20%);
      }
    `;
    const result = downlevelSrgbColorMixes(source);

    expect(result).toContain("background: var(--color-surface);");
    expect(result).toContain("border: 1px solid var(--color-border);");
    expect(result).not.toContain("color-mix(in srgb");
  });

  it("converts hard-coded OKLCH palette values to old rgb syntax", () => {
    const result = downlevelOklchColors(
      ":root { --color-red-500: oklch(63.7% .237 25.331); }",
    );

    expect(result).toMatch(
      /--color-red-500:\s*rgb\(\d+,\s*\d+,\s*\d+\)/,
    );
    expect(result).not.toContain("oklch(");
  });

  it("adds a theme-aware fallback after the build-generated static color", () => {
    const source = ".card{background:#211d18}"
      + "@supports (color:color-mix(in lab,red,red)){"
      + ".card{background:color-mix(in srgb,var(--color-surface-elevated) 90%,var(--color-accent) 10%)}}";
    const result = addLegacySupportsForSrgbColorMixes(source);

    expect(result).toContain(
      "@supports not (color:color-mix(in lab,red,red)){"
      + ".card{background:var(--color-surface-elevated)}}",
    );
  });
});

describe("container queries", () => {
  it("are not used on the learning and settings pages: the TV's WebView 101 ignores them", () => {
    const files = globSync("src/{learning,settings}/**/*.{css,tsx}").filter((file) => !file.includes(".test."));
    expect(files.length).toBeGreaterThan(20);
    expect(files.filter((file) => /@container\b|container-type:/.test(readFileSync(file, "utf8")))).toEqual([]);
  });
});

describe("Android board scope", () => {
  it("anchors each selector once and preserves nested selector lists", () => {
    const css = downlevelOllBoardScope(`
      @scope (.oll-board-runtime) {
        :scope.dragging, .plain, :is(:scope.ready, :scope.busy) { inset: 0; }
        :where(:scope.stage) .card:is(.a, .b):not([class*="emphasis-"]) { color: teal; }
      }
    `);
    expect(css).toContain(".oll-board-runtime.dragging, .oll-board-runtime .plain, :is(.oll-board-runtime.ready, .oll-board-runtime.busy)");
    expect(css).toContain('.oll-board-runtime.stage .card:is(.a, .b):not([class*="emphasis-"])');
    expect(css).toContain("top: 0; right: 0; bottom: 0; left: 0;");
    expect(css).not.toContain(":scope");
  });

  it("keeps stage paint, marks and reduced motion in the installed board stylesheet", () => {
    const path = createRequire(import.meta.url).resolve("octos-lesson-language/web-runtime/styles.css");
    const css = downlevelOllBoardScope(readFileSync(path, "utf8")).replace(/\s+/g, " ");
    const stage = ".oll-board-runtime.presentation-stage";
    const unmarked = ':not([class*="emphasis-"])';

    expect(css).not.toMatch(/:scope|@scope/);
    expect(css).toContain(".oll-board-runtime .board-node { position: absolute;");
    expect(css).toContain(`${stage} .board-node { border-color: transparent; background: transparent;`);
    expect(css).toContain(`${stage} .board-continued { border-color: transparent; background: transparent;`);
    expect(css).toContain(`${stage} .board-node:is(.active, .focused)${unmarked}`);
    expect(css).toContain(`${stage} .board-node.kind-note${unmarked} { background: transparent;`);
    expect(css).toContain(`${stage} .board-node.spot-lit${unmarked} { box-shadow: -9px 0 0 -6px #168398;`);
    expect(css).toContain(`${stage} .board-node.kind-note.spot-lit${unmarked}`);
    expect(css).toContain(`${stage} .spot-dimmed { opacity: .38;`);
    expect(css).toContain(`${stage} .spot-receded { opacity: .2;`);
    expect(css).toContain(`${stage} .board-node.takeaway${unmarked} { background-image: linear-gradient(#916700`);
    for (const mark of ["focus", "supporting", "warning", "resolved"]) {
      expect(css).toContain(`${stage} .board-node.emphasis-${mark} {`);
    }
    expect(css).toContain("@media (prefers-reduced-motion: reduce) { .oll-board-runtime .base-ten-unit { transition: none;");
    expect(css).toContain(`${stage} :is(.board-node, .board-group, .connection-line, .connection-label-badge, .math-annotation-layer [data-nodes]) { transition: none;`);
    expect(css).toContain("@keyframes place-value-pop { from {");
  });
});
