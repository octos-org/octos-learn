// @vitest-environment node
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("documents a release check that selects the prepared showcase archives", () => {
  const runbook = readFileSync("docs/PUBLIC_DEPLOYMENT_RUNBOOK.md", "utf8");
  expect(runbook).toContain("OCTOS_TEST_RELEASE_SHOWCASE=1 pnpm exec playwright test -c playwright.showcase.config.ts");
});
