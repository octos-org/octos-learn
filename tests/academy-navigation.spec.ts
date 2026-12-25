import { expect, test, type Page } from "@playwright/test";
import { Harness } from "./worksheet-harness";

let harness: Harness;
test.beforeEach(async ({ page }) => {
  harness = new Harness();
  harness.academy = true;
  await harness.start();
  await harness.install(page);
});
test.afterEach(async () => {
  await harness.stop();
  expect(harness.outside).toEqual([]);
});

async function openSavedBoards(page: Page) {
  await page.addInitScript(() => {
    const boards = Array.from({ length: 32 }, (_, index) => ({
      id: "learn-" + (index + 1), title: "Board " + (index + 1),
      status: "paused", createdAt: 32 - index, updatedAt: 32 - index,
    }));
    localStorage.setItem("octos_learning_sessions_v2:learner", JSON.stringify(boards));
  });
  await page.goto("/");
}

test("keyboard pagination focuses the first new board even when Show more disappears", async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 540 });
  await openSavedBoards(page);
  const cards = page.locator(".course-launcher-session-open");
  const more = page.getByRole("button", { name: "显示更多白板" });
  await expect(cards).toHaveCount(8);
  for (const count of [16, 24, 32]) {
    for (let i = 0; i < 80; i++) {
      if (await more.evaluate(button => button === document.activeElement)) break;
      await page.keyboard.press("Tab");
    }
    await expect(more).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(cards).toHaveCount(count);
    const first = cards.nth(count - 8);
    await expect(first).toBeFocused();
    await expect(first).toBeInViewport();
  }
  await expect(more).toHaveCount(0);
});

test("Hall shows each saved board at every breakpoint and opens the last one", async ({ page }) => {
  await openSavedBoards(page);
  const cards = page.locator(".course-launcher-session-card");
  const more = page.getByRole("button", { name: "显示更多白板" });
  for (const count of [8, 16, 24, 32]) {
    if (count > 8) await more.click();
    await expect(cards).toHaveCount(count);
    for (const [width, columns] of [[1440, 4], [960, 3], [760, 2], [390, 1]]) {
      await page.setViewportSize({ width, height: 800 });
      await expect(page.locator(".course-launcher-session-card:visible")).toHaveCount(count);
      expect(await cards.evaluateAll(nodes => new Set(nodes.map(node => node.getBoundingClientRect().left)).size)).toBe(columns);
    }
  }
  await expect(more).toHaveCount(0);
  const last = cards.last().locator(".course-launcher-session-open");
  await expect(last).toContainText("Board 32");
  await last.click();
  await expect(page).toHaveURL(/\/board\?session=learn-32$/);
});

test("medal artwork preserves label position and detail keeps keyboard focus", async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 540 });
  await page.goto("/achievements");
  const medal = page.locator(".academy-medal-button").last();
  const label = medal.locator(".academy-medal-name");
  const offset = () => label.evaluate(node => node.getBoundingClientRect().top - node.parentElement!.getBoundingClientRect().top);
  await expect(medal.locator(".academy-medal-sub")).toBeVisible();
  await expect(medal.locator("svg")).toHaveCount(0);
  const before = await offset();
  await medal.scrollIntoViewIfNeeded();
  await expect(medal.locator("svg")).toBeVisible();
  expect(await offset()).toBeCloseTo(before, 1);
  await medal.click();
  const close = page.getByRole("dialog").getByRole("button");
  await expect(close).toBeFocused();
  await expect(page.locator("main.academy-page")).toHaveJSProperty("inert", true);
  for (const key of ["Tab", "Shift+Tab"]) {
    await page.keyboard.press(key);
    await expect(close).toBeFocused();
  }
  await page.locator(".academy-tabs button").first().evaluate(node => node.focus());
  await expect(close).toBeFocused();
  await page.locator("main.academy-page").evaluate(node => node.scrollTop = 0);
  await page.keyboard.press("Escape");
  await expect(medal).toBeFocused();
  await expect(medal).toBeInViewport();
});
