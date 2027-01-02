import { expect, test } from "@playwright/test";

for (const [width, height] of [[680,540], [960,540], [1280,720], [1440,900], [1920,1080]]) {
  test.describe(`Atlas at ${width} × ${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true, deviceScaleFactor: width === 960 ? 4 : 1 });

    test.beforeEach(async ({ page }) => {
      if (width === 960) await page.addInitScript(() => {
        // Exercise the WebView 101 fallbacks in current Chromium.
        Reflect.deleteProperty(CanvasRenderingContext2D.prototype,"roundRect");
        Reflect.deleteProperty(URLSearchParams.prototype,"size");
        for (const method of ["toSorted","toReversed","toSpliced","with"]) Reflect.deleteProperty(Array.prototype,method);
        for (const method of ["union","intersection","difference"]) Reflect.deleteProperty(Set.prototype,method);
        document.addEventListener("readystatechange", () => {
          document.documentElement.dataset.runtimePlatform = "android";
        }, { once:true });
      });
      await page.route("/api/**", route => route.fulfill({ json: {} }));
    });

    if (width === 960) test("skips hidden picker sizing and preserves Android remote navigation", async ({ page }) => {
      await page.goto("/atlas");
      const picker = page.locator(".atlas-picker");
      const select = picker.locator("select");
      await expect(select).toHaveCSS("min-width","0px");
      await expect(picker).toHaveCSS("width","1px");
      await expect(picker).toHaveCSS("height","1px");
      const buttons = page.locator(".atlas-scale button");
      await expect(buttons).toHaveCount(4);
      for (const button of await buttons.all()) await expect(button).toHaveCSS("transition-property","none");
      await buttons.nth(1).press("ArrowRight");
      await expect(select).toBeFocused();
      await expect(picker).toHaveCSS("clip-path","none");
      await expect(picker).toHaveCSS("width","215px");
      await expect(picker).toHaveCSS("height","46px");
      await expect(select).toHaveCSS("width","215px");
      await expect(select).toBeInViewport({ ratio:1 });
      await select.selectOption("CNM-ATRI");
      await expect(page.getByRole("dialog", { name:"三角形面积" })).toBeVisible();
      await expect(select).toBeFocused();
      await select.press("ArrowLeft");
      await expect(buttons.nth(1)).toBeFocused();
      await expect(picker).toHaveCSS("width","1px");
      await expect(select).toHaveCSS("min-width","0px");
    });

    test("keeps Android card content scrollable and the close button fully inside the card", async ({ page }) => {
      await page.goto("/atlas?star=CNM-ATRI");
      const card = page.getByRole("dialog", { name:"三角形面积" });
      await expect(card).toBeVisible();
      await page.evaluate(() => { document.documentElement.dataset.runtimePlatform = "android"; });
      await expect(card).toHaveCSS("contain",/^(content|layout style paint)$/);
      await expect(card).toBeInViewport({ ratio:1 });
      const close = card.getByRole("button", { name:"关闭" });
      await expect(close).toBeInViewport({ ratio:1 });
      const textRight = await card.locator(".catalog-stage").evaluate(el => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return range.getBoundingClientRect().right;
      });
      expect(textRight).toBeLessThanOrEqual((await close.boundingBox())!.x);
      expect(await card.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
      const last = card.locator(".catalog-link p").last();
      await card.evaluate(el => { el.scrollTop = el.scrollHeight; });
      await expect(last).toBeInViewport({ ratio:1 });
      if (width <= 960) expect(await card.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
      await card.evaluate(el => { el.scrollTop = 0; });
      await expect(close).toBeInViewport({ ratio:1 });
      await close.tap();
      await expect(card).toBeHidden();
    });

    test("keeps touch controls in the viewport and clear of the card and legends", async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", error => errors.push(error.message));
      await page.goto("/atlas?star=CNM-ATRI");
      const card = page.getByRole("dialog", { name:"三角形面积" });
      await expect(card).toBeVisible();
      const sky = page.locator(".star-atlas-sky");
      await expect(sky).toHaveCSS("user-select","none");
      if (width === 960) {
        await expect(sky).toHaveAttribute("width","1920");
        await expect(sky).toHaveAttribute("height","988");
        await expect(page.locator(".cone-labels")).toHaveAttribute("width","0");
        await expect(page.locator(".cone-labels")).toHaveAttribute("height","0");
      }
      const stack = page.locator(".star-atlas-zoom");
      for (const open of [true,false]) {
        for (const name of ["放大","缩小","重置视角"]) {
          const button = stack.getByRole("button", { name });
          await expect(button).toBeVisible();
          await expect(button).toBeInViewport({ ratio:1 });
          const rect = (await button.boundingBox())!;
          expect(Math.min(rect.width,rect.height)).toBeGreaterThanOrEqual(44);
          await button.tap();
        }
        const controls = (await stack.boundingBox())!;
        for (const selector of [".catalog-key",".star-atlas-controls",open ? ".star-atlas-card" : ".cone-domains"]) {
          if (selector === ".catalog-key" && !await page.locator(selector).isVisible()) continue;
          const box = (await page.locator(selector).boundingBox())!;
          expect(controls.x + controls.width <= box.x || box.x + box.width <= controls.x ||
            controls.y + controls.height <= box.y || box.y + box.height <= controls.y).toBe(true);
        }
        if (open) {
          if (width === 680) {
            const sheet = (await card.boundingBox())!;
            const canvas = (await sky.boundingBox())!;
            expect(sheet.height).toBeLessThanOrEqual(canvas.height/2);
            expect(sheet.y+sheet.height).toBeCloseTo(canvas.y+canvas.height-10,0);
            expect(controls.y+controls.height).toBeLessThan(sheet.y);
          }
          await card.getByRole("button", { name:"关闭" }).tap();
          await expect(card).toBeHidden();
          await expect(sky).toBeFocused();
          await expect(page.locator(".catalog-search input")).not.toBeFocused();
        }
      }
      expect(errors).toEqual([]);
    });

    if (width <= 960) test("orbits and pinches the canvas without selecting a star", async ({ page }) => {
      await page.emulateMedia({ reducedMotion:"reduce" });
      await page.goto("/atlas");
      const sky = page.locator("canvas.star-atlas-sky");
      await expect(sky).toBeVisible();
      const bounds = (await sky.boundingBox())!;
      const x = bounds.x+bounds.width/2, y = bounds.y+bounds.height*.45;
      const session = await page.context().newCDPSession(page);
      const touch = (type: "touchStart" | "touchMove" | "touchEnd", ...xs: number[]) =>
        session.send("Input.dispatchTouchEvent",{ type, touchPoints:xs.map((x,id) => ({ id,x,y })) });
      // Reduced motion freezes the sky, so only the orbit can change its pixels.
      const pixels = () => sky.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
      const before = await pixels();
      await touch("touchStart",x);
      await touch("touchMove",x+70);
      await touch("touchEnd");
      await expect.poll(async () => (await pixels()) !== before).toBe(true);
      const plus = page.getByRole("button",{ name:"放大" });
      await expect(plus).toBeEnabled();
      for (let n=0; n<2; n++) {
        await touch("touchStart",x-20,x+20);
        await touch("touchMove",x-140,x+140);
        await touch("touchEnd");
      }
      await expect(plus).toBeDisabled();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await page.getByRole("button",{ name:"重置视角" }).tap();
      await expect(plus).toBeEnabled();
      await session.detach();
    });
  });
}
