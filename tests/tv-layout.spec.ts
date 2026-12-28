import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 4, reducedMotion: "no-preference" });

test("TV four-line narration leaves the course slider usable", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/tests/fixtures/widget.html?signedIn&android&slider");
  const slider = page.locator(".learning-variable-control input:visible").first();
  await expect(slider).toBeInViewport();
  const controls = (await page.locator(".learning-variable-controls").first().boundingBox())!;
  const caption = (await page.locator(".octos-teacher-caption").boundingBox())!;
  expect(controls.y + controls.height < caption.y || controls.x + controls.width < caption.x).toBe(true);
  const before = await slider.inputValue();
  await slider.click();
  await expect(slider).not.toHaveValue(before);
});

for (const skin of ["portrait", "ocean"]) {
  test(`TV course outline leaves space for scrolling with ${skin}`, async ({ page }) => {
    await page.goto(`/tests/fixtures/tv-layout.html?skin=${skin}`);
    const outline = page.locator(".oll-course-outline");
    await outline.locator("button").click();
    expect(await outline.getAttribute("data-portrait")).toBe(skin === "portrait" ? "true" : null);
    const panel = outline.locator(".oll-course-outline-panel");
    const box = (await panel.boundingBox())!;
    const scroll = (await outline.locator("nav").boundingBox())!;
    const bar = (await page.locator(".learning-workspace-topbar").boundingBox())!;
    const trigger = (await outline.locator(".oll-course-outline-trigger").boundingBox())!;
    const avatar = (await page.locator(".octos-teacher-avatar").boundingBox())!;
    await expect(page.locator(".octos-teacher-halo")).toHaveCSS("pointer-events", "none");
    expect(box.y).toBeGreaterThan(bar.y + bar.height);
    expect(box.y + box.height).toBeLessThan(trigger.y);
    expect(trigger.y + trigger.height).toBeLessThan(avatar.y);
    expect(box.height).toBeGreaterThanOrEqual(300);
    expect(scroll.height).toBeGreaterThanOrEqual(220);
    await expect(panel).toHaveCSS("backdrop-filter", "none");
    await expect(outline.locator(".oll-course-outline-trigger")).toHaveCSS("backdrop-filter", "none");
  });
}

for (const [width, height, mode] of [
  [960, 540, "android"], [1920, 1080, "guest"], [390, 844, "guest"], [900, 414, "dock"],
  [844, 390, "signedIn"], [844, 390, "dock"], [844, 390, "guest"],
  [960, 540, "signedIn"], [960, 540, "dock"], [960, 540, "guest"],
] as const) {
  test(`${mode} outline wraps long math titles without covering actions at ${width} × ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const query = mode === "android" ? "" : `&web&${mode}`;
    await page.goto(`/tests/fixtures/tv-layout.html?skin=portrait${query}`);
    const trigger = page.locator(".oll-course-outline-trigger");
    await trigger.click();
    await page.locator(".oll-course-expand").click();
    const panel = page.getByRole("dialog");
    const box = (await panel.boundingBox())!;
    const bar = (await page.locator(".learning-workspace-topbar").boundingBox())!;
    const triggerBox = (await trigger.boundingBox())!;
    expect(box.y).toBeGreaterThan(bar.y + bar.height);
    expect(box.y + box.height < triggerBox.y || box.x + box.width < triggerBox.x).toBe(true);
    expect(box.height).toBeGreaterThanOrEqual(200);
    expect(box.y + box.height).toBeLessThanOrEqual(height);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    if (width === 1920) expect(box.height).toBeGreaterThanOrEqual(760);
    await expect(panel.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "2");
    await expect(panel.getByRole("progressbar")).toHaveAttribute("aria-valuemax", "20");
    await expect(panel.locator(".oll-course-beat-main .katex").first()).toBeVisible();
    expect(await panel.locator("nav").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    for (const selector of [".oll-course-step-main", ".oll-course-beat-main"]) {
      const button = panel.locator(selector + '[aria-current="step"]');
      const lines = await button.evaluate(el => {
        const title = el.lastElementChild!;
        return title.getBoundingClientRect().height / parseFloat(getComputedStyle(title).lineHeight);
      });
      expect(lines).toBeGreaterThan(1);
      expect(lines).toBeLessThan(2.2);
      expect(await button.evaluate(el =>
        el.getBoundingClientRect().right < el.nextElementSibling!.getBoundingClientRect().left,
      )).toBe(true);
    }
    await panel.getByRole("button", { name: "关闭本课目录" }).click();
    await expect(panel).toBeHidden();
    await expect(trigger).toBeFocused();
  });
}

for (const awards of [1, 8]) {
  test(`TV celebration keeps the entire burst on screen with ${awards} awards`, async ({ page }) => {
    // Apply the pause before the first style calculation, even on a slow font load.
    await page.addInitScript(() => {
      document.addEventListener("readystatechange", () => {
        const style = document.createElement("style");
        style.textContent = ".award-ceremony * { animation-play-state: paused !important; }";
        document.head.append(style);
      }, { once: true });
    });
    await page.goto(`/tests/fixtures/tv-layout.html?awards=${awards}`);
    await expect(page.locator(".award-medal")).toBeVisible();
    const geometry = await page.evaluate(async () => {
      await document.fonts.ready;
      const get = (selector: string) => document.querySelector<HTMLElement>(selector)!;
      const flash = get(".award-flash");
      const delays = ["medal", "flash", "halo", "kicker", "name", "condition", "presenter"]
        .map(name => getComputedStyle(get(".award-" + name)).animationDelay);
      const edges = [".award-halo", ".award-rays", ".award-shock", ".award-shock.is-second"].map(selector => {
        const node = get(selector);
        const animation = node.getAnimations()[0];
        animation.pause();
        const { delay, duration } = animation.effect!.getTiming();
        animation.currentTime = delay + Number(duration) * (selector === ".award-halo" ? .5 : .999);
        const { top, bottom, width } = node.getBoundingClientRect();
        return { top, bottom, width };
      });
      return { edges, delays, gradient: getComputedStyle(flash).backgroundImage, inset: getComputedStyle(flash).inset };
    });
    console.log(geometry);
    expect(geometry.inset).toBe("0px");
    const radius = /([\d.]+)vmin at 50% 42%/u.exec(geometry.gradient);
    expect(Number(radius?.[1])).toBeLessThan(42);
    expect(geometry.gradient).toContain("rgba(0, 0, 0, 0) 100%");
    expect(geometry.delays).toEqual(["0s", "0.12s", "0.12s", "0.18s", "0.25s", "0.35s", "0.45s"]);
    for (const edge of geometry.edges) {
      expect(edge.top).toBeGreaterThan(0);
      expect(edge.bottom).toBeLessThan(540);
      expect(edge.width).toBeGreaterThan(200);
    }
  });
}
