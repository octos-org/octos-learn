import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 4, reducedMotion: "no-preference" });

for (const skin of ["portrait", "ocean"]) {
  test(`TV course outline leaves space for scrolling with ${skin}`, async ({ page }) => {
    await page.goto(`/tests/fixtures/tv-layout.html?skin=${skin}`);
    const outline = page.locator(".oll-course-outline");
    await outline.locator("button").click();
    expect(await outline.getAttribute("data-portrait")).toBe(skin === "portrait" ? "true" : null);
    const panel = outline.locator(".oll-course-outline-panel");
    const box = (await panel.boundingBox())!;
    const scroll = (await outline.locator("nav").boundingBox())!;
    console.log(skin, { box, scroll });
    expect(box.y).toBeGreaterThanOrEqual(56);
    expect(box.y + box.height).toBeLessThanOrEqual(468);
    expect(box.height).toBeGreaterThanOrEqual(300);
    expect(scroll.height).toBeGreaterThanOrEqual(220);
    await expect(panel).toHaveCSS("backdrop-filter", "none");
    await expect(outline.locator(".oll-course-outline-trigger")).toHaveCSS("backdrop-filter", "none");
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
