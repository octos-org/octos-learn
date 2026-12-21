// The standalone Arcade (docs/ARCADE_PLAN.md decision 18, M1): full rounds by
// number pad and by tapped choices, with no learning server behind the page.

import { expect, test, type Page } from "@playwright/test";

/** The learning server's paths, not the app's own src/api modules. */
const serverPath = (url: URL) => url.pathname.startsWith("/api/");

function solve(tokens: string[]): number {
  if (tokens.length > 5) {
    // Three numbers, maybe with brackets: plain JavaScript keeps the usual order.
    const js = tokens.slice(0, -2).join(" ").replace(/−/g, "-").replace(/×/g, "*").replace(/÷/g, "/");
    return Function(`return (${js})`)() as number;
  }
  const [a, op, b, , c] = tokens;
  const apply: Record<string, (x: number, y: number) => number> = { "+": (x, y) => x + y, "−": (x, y) => x - y, "×": (x, y) => x * y, "÷": (x, y) => x / y };
  if (c === "?") return apply[op](Number(a), Number(b));
  const whole = Number(c);
  const known = Number(a === "?" ? b : a);
  if (op === "+") return whole - known;
  throw new Error(`Unexpected prompt ${tokens.join(" ")}`);
}

async function promptTokens(page: Page): Promise<string[]> {
  return page.locator(".arcade-fact-strip > span:not(.arcade-paperclip)").allInnerTexts();
}

async function playRound(page: Page, answer: (value: number) => Promise<void>) {
  const round = page.locator("main.arcade-round");
  await page.getByRole("button", { name: "开始" }).click();
  for (let index = 0; index < 20; index++) {
    await expect(round).toHaveAttribute("data-index", String(index));
    await expect(round).toHaveAttribute("data-phase", "asking");
    await answer(solve(await promptTokens(page)));
  }
  await expect(round).toHaveAttribute("data-phase", "results");
}

test.describe("Arcade", () => {
  test("plays a full number-pad round with no server and keeps progress on the device", async ({ page }) => {
    const calls: string[] = [];
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    // The learning server is down: every API call fails.
    await page.route(serverPath, route => { calls.push(route.request().url()); return route.abort(); });

    await page.goto("/arcade");
    await page.getByRole("link", { name: "开始玩" }).click();
    await page.locator(".arcade-skill-card").filter({ hasText: "10 以内加减" }).click();
    await page.getByRole("button", { name: "数字键盘" }).click();
    await page.locator(".arcade-game-card").filter({ hasText: "页边快跑" }).click();
    await expect(page.locator("canvas.arcade-game-canvas")).toBeVisible();

    await playRound(page, async value => { await page.keyboard.type(String(value)); });
    // The final scene plays for a moment before the results card (owner, 2026-11-28).
    const results = page.getByRole("region", { name: "本局结果" });
    await expect(results).toHaveCount(0);
    await expect(page.locator(".arcade-linger-hint")).toBeVisible();
    await expect(results).toContainText("答对 20 / 20 题");
    await expect(results).toContainText("最长连对 20 题");
    // The game's own heading and round goal, and three stamps.
    await expect(results.getByRole("heading")).toHaveText("跑完啦！");
    await expect(results).toContainText("抓到 20 个金回形针，把橡皮甩开了 5 步！");
    await expect(results.getByLabel("3 个印章")).toBeVisible();
    await expect(page.locator(".arcade-progress-strip li.is-right")).toHaveCount(20);

    // The game card keeps the best stamps.
    await page.goto("/arcade/skills/add-sub-10/games");
    await expect(page.locator(".arcade-game-card").filter({ hasText: "页边快跑" }).getByLabel("最好成绩：3 个印章")).toBeVisible();

    await page.goto("/arcade");
    await expect(page.locator(".arcade-home-total")).toContainText(/已收集 \d+ 滴墨水/);
    await expect(page.locator(".arcade-home-total")).not.toContainText("已收集 0 滴");
    // Only the app shell's sign-in check touches the server; the Arcade itself makes no request.
    expect(calls.filter(url => !url.includes("/api/auth/status"))).toEqual([]);
    expect(errors).toEqual([]);
  });

  test("plays a full two-choice round by tapping, and a wrong pick comes back later", async ({ page }) => {
    await page.route(serverPath, route => route.abort());
    await page.goto("/arcade/play/mul-2-5-10/margin-run?input=tap");
    await expect(page.locator("canvas.arcade-game-canvas")).toBeVisible();
    let missed = false;
    await playRound(page, async value => {
      const choices = page.locator(".arcade-choice");
      const texts = await choices.allInnerTexts();
      expect(texts).toHaveLength(2);
      expect(texts.map(Number)).toContain(value);
      const right = texts.findIndex(text => Number(text) === value);
      if (!missed) {
        // Miss the first item on purpose, then fix it: the right pick moves on at once.
        missed = true;
        await choices.nth(1 - right).click();
        await expect(choices.nth(1 - right)).toHaveClass(/is-wrong/);
        await expect(choices.nth(right)).toHaveClass(/is-right/);
        const started = Date.now();
        await choices.nth(right).click();
        await expect(page.locator("main.arcade-round")).toHaveAttribute("data-index", "1");
        expect(Date.now() - started).toBeLessThan(1000);
        return;
      }
      await choices.nth(right).click();
    });
    const results = page.getByRole("region", { name: "本局结果" });
    await expect(results).toContainText("答对 19 / 20 题");
    // The fixed miss shows in the progress strip, lighter.
    await expect(page.locator(".arcade-progress-strip li.is-fixed")).toHaveCount(1);
  });

  test("plays a full Paper Glider round in watercolor and releases the canvas on leaving", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route(serverPath, route => route.abort());
    await page.goto("/arcade/skills/add-sub-20/games");
    await page.locator(".arcade-game-card").filter({ hasText: "纸飞机" }).click();
    await expect(page.locator("canvas.arcade-game-canvas")).toBeVisible();
    let missed = false;
    await playRound(page, async value => {
      if (!missed) {
        // A wrong digit, then the right number straight after: both get a response at once.
        missed = true;
        const wrong = String((Number(String(value)[0]) + 1) % 10);
        const started = Date.now();
        await page.keyboard.type(wrong);
        await expect(page.locator("main.arcade-round")).toHaveAttribute("data-phase", "feedback");
        await page.keyboard.type(String(value));
        await expect(page.locator("main.arcade-round")).toHaveAttribute("data-index", "1");
        expect(Date.now() - started).toBeLessThan(1000);
        return;
      }
      await page.keyboard.type(String(value));
    });
    const results = page.getByRole("region", { name: "本局结果" });
    await expect(results).toContainText("答对 19 / 20 题");
    await expect(results.getByRole("heading")).toHaveText("安全降落！");
    await expect(results).toContainText(/穿过 20 个圆环，其中金环 4 个/);
    await page.getByRole("link", { name: "换个游戏" }).click();
    await expect(page.locator("canvas.arcade-game-canvas")).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test("plays a full two-choice Star Sketch round in chalk, fixing a miss at once, and releases the canvas", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route(serverPath, route => route.abort());
    await page.goto("/arcade/play/add-sub-10/star-sketch?input=tap");
    await expect(page.locator("canvas.arcade-game-canvas")).toBeVisible();
    let missed = false;
    await playRound(page, async value => {
      const choices = page.locator(".arcade-choice");
      const texts = await choices.allInnerTexts();
      const right = texts.findIndex(text => Number(text) === value);
      if (!missed) {
        missed = true;
        await choices.nth(1 - right).click();
        await expect(choices.nth(1 - right)).toHaveClass(/is-wrong/);
        const started = Date.now();
        await choices.nth(right).click();
        await expect(page.locator("main.arcade-round")).toHaveAttribute("data-index", "1");
        expect(Date.now() - started).toBeLessThan(1000);
        return;
      }
      await choices.nth(right).click();
    });
    const results = page.getByRole("region", { name: "本局结果" });
    await expect(results).toContainText("答对 19 / 20 题");
    await expect(results.getByRole("heading")).toHaveText("星空画好啦！");
    await expect(results).toContainText(/个星座里，\d+ 个闪着金光/);
    await page.getByRole("link", { name: "换个游戏" }).click();
    await expect(page.locator("canvas.arcade-game-canvas")).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test("plays a full Up the Page round in crayon, where a miss left unfixed adds no block", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route(serverPath, route => route.abort());
    await page.goto("/arcade/skills/add-sub-10/games");
    await page.locator(".arcade-game-card").filter({ hasText: "一页登顶" }).click();
    await expect(page.locator("canvas.arcade-game-canvas")).toBeVisible();
    let missed = false;
    await playRound(page, async value => {
      if (!missed) {
        // A wrong number and no fix: the block is lifted away, no floor is added, and the round goes on.
        missed = true;
        await page.keyboard.type(String((Number(String(value)[0]) + 1) % 10));
        await expect(page.locator("main.arcade-round")).toHaveAttribute("data-phase", "feedback");
        await expect(page.locator("main.arcade-round")).toHaveAttribute("data-index", "1");
        return;
      }
      await page.keyboard.type(String(value));
    });
    // A tap skips the final scene; the tower is 19 floors high.
    await page.mouse.click(480, 300);
    const results = page.getByRole("region", { name: "本局结果" });
    await expect(results).toContainText("答对 19 / 20 题");
    await expect(results).toContainText("塔高 19 层");
    await expect(results.getByLabel("3 个印章")).toBeVisible();
    await expect(page.locator(".arcade-progress-strip li.is-missed")).toHaveCount(1);
    await page.getByRole("link", { name: "换个游戏" }).click();
    await expect(page.locator("canvas.arcade-game-canvas")).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test("plays three-number rounds, with brackets, and the strip fits a phone", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route(serverPath, route => route.abort());
    await page.goto("/arcade/skills");
    await expect(page.locator(".arcade-skill-card").filter({ hasText: "带括号的混合运算" })).toContainText("0 / 150");
    await page.goto("/arcade/play/brackets-100/up-the-page?input=keypad");
    let brackets = 0;
    await playRound(page, async value => {
      const tokens = await promptTokens(page);
      if (tokens.some(token => token.includes("("))) brackets++;
      await page.keyboard.type(String(value));
    });
    expect(brackets).toBe(20);
    await expect(page.getByRole("region", { name: "本局结果" })).toContainText("答对 20 / 20 题");

    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto("/arcade/play/mixed-ops-100/margin-run?input=tap");
    await page.getByRole("button", { name: "开始" }).click();
    await expect(page.locator("main.arcade-round")).toHaveAttribute("data-phase", "asking");
    const strip = await page.locator(".arcade-fact-strip").boundingBox();
    expect(strip!.x).toBeGreaterThanOrEqual(0);
    expect(strip!.x + strip!.width).toBeLessThanOrEqual(360);
    expect(errors).toEqual([]);
  });

  test("the music and sound-effect switches are kept on the device", async ({ page }) => {
    await page.route(serverPath, route => route.abort());
    await page.goto("/arcade/play/add-sub-5/up-the-page?input=keypad");
    const music = page.getByRole("button", { name: "音乐" });
    const effects = page.getByRole("button", { name: "音效" });
    await expect(music).toHaveAttribute("aria-pressed", "true");
    await music.click();
    await expect(music).toHaveAttribute("aria-pressed", "false");
    await page.reload();
    await expect(page.getByRole("button", { name: "音乐" })).toHaveAttribute("aria-pressed", "false");
    await expect(effects).toHaveAttribute("aria-pressed", "true");
    // Sound starts with the Start tap, and the round plays on with the music off.
    await page.getByRole("button", { name: "开始" }).click();
    await expect(page.locator("main.arcade-round")).toHaveAttribute("data-phase", "asking");
  });

  test("Show me reveals the answer and leaving early ends the round", async ({ page }) => {
    await page.route(serverPath, route => route.abort());
    await page.goto("/arcade/play/add-sub-5/margin-run?input=keypad");
    await page.getByRole("button", { name: "开始" }).click();
    const round = page.locator("main.arcade-round");
    await expect(round).toHaveAttribute("data-phase", "asking");
    const expected = solve(await promptTokens(page));
    await page.getByRole("button", { name: "告诉我" }).click();
    await expect(page.locator(".arcade-fact-strip .arcade-blank")).toHaveText(String(expected));
    await expect(page.locator(".arcade-fact-note")).toBeVisible();
    await page.getByRole("button", { name: "← 返回" }).click();
    await expect(page).toHaveURL(/\/arcade\/skills\/add-sub-5\/games$/);
    await expect(page.locator("canvas.arcade-game-canvas")).toHaveCount(0);
  });

  test("plays a body round from replayed landmarks: calibration, moves, a fix by crossing over, Show me and losing the child", async ({ page }) => {
    test.setTimeout(120_000);
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route(serverPath, route => route.abort());
    // The device lists a camera, so the game picker offers body input.
    await page.addInitScript(() => {
      navigator.mediaDevices.enumerateDevices = async () => [{ kind: "videoinput", deviceId: "", groupId: "", label: "", toJSON: () => ({}) } as MediaDeviceInfo];
    });
    await page.goto("/arcade/skills/add-sub-10/games");
    await page.getByRole("button", { name: "体感（摄像头）" }).click();
    await page.locator(".arcade-game-card").filter({ hasText: "页边快跑" }).click();
    await expect(page).toHaveURL(/input=body/);
    await expect(page.locator(".arcade-intro")).toContainText("不录像，也不上传");

    // Landmarks are replayed in place of the camera and the pose model (the model is checked on a real device).
    await page.evaluate(async () => {
      const sourceUrl = "/src/arcade/body/camera-pose-source.ts";
      const poseUrl = "/src/arcade/body/synthetic-pose.ts";
      const { CameraPoseSource } = await import(/* @vite-ignore */ sourceUrl);
      const { standingPose } = await import(/* @vite-ignore */ poseUrl);
      type Callbacks = { onState(state: string): void; onFrame(frame: unknown): void };
      const w = window as unknown as { feed?: Callbacks | null; stops: number; stand: (x: number | null, frames: number) => Promise<void> };
      w.stops = 0;
      CameraPoseSource.prototype.start = async function (callbacks: Callbacks) {
        w.feed = callbacks;
        callbacks.onState("starting");
        callbacks.onState("loading");
        callbacks.onState("running");
      };
      CameraPoseSource.prototype.stop = function () {
        w.stops++;
        w.feed = null;
      };
      let time = 0;
      let at = 0.5;
      // The child walks at about 0.75 frame widths a second; null means no one in view.
      w.stand = async (x, frames) => {
        for (let i = 0; i < frames; i++) {
          time += 66;
          if (x !== null) at += Math.max(-0.05, Math.min(0.05, x - at));
          w.feed?.onFrame({ timeMs: time, poses: x === null ? [] : [standingPose({ x: at, width: 0.15 })], width: 640, height: 480 });
          await new Promise(resolve => setTimeout(resolve, 0));
        }
      };
    });
    const stand = (x: number | null, frames: number) => page.evaluate(([x, frames]) => (window as unknown as { stand: (x: number | null, frames: number) => Promise<void> }).stand(x, frames), [x, frames] as const);
    const round = page.locator("main.arcade-round");
    const check = page.locator(".arcade-body-check");

    await page.getByRole("button", { name: "开始" }).click();
    await expect(page.locator(".arcade-camera-on")).toBeVisible();
    await stand(null, 2);
    await expect(check).toHaveAttribute("data-prompt", "find");
    await stand(0.5, 20);
    await expect(check).toHaveCount(0);

    const sideOf = async () => {
      const value = solve(await promptTokens(page));
      const choices = (await page.locator(".arcade-choice").allInnerTexts()).map(Number);
      return choices[0] === value ? -1 : 1;
    };
    const step = 1.4 * 0.15;
    for (let index = 0; index < 20; index++) {
      await expect(round).toHaveAttribute("data-index", String(index));
      await expect(round).toHaveAttribute("data-phase", "asking");
      // Back in the middle before the item can be answered.
      await stand(0.5, 8);
      await expect(page.locator(".arcade-body-guide")).not.toHaveClass(/is-away/);
      const side = await sideOf();
      if (index === 2) {
        // The wrong side, then straight across to the right one.
        await stand(0.5 - side * step, 12);
        await expect(page.locator(".arcade-choice.is-wrong")).toHaveCount(1);
        await stand(0.5 + side * step, 20);
      } else if (index === 4) {
        // Standing in the middle for about 8 s shows the answer; then the child goes to it.
        await stand(0.5, 125);
        await expect(page.locator(".arcade-fact-note")).toContainText("看一眼");
        await stand(0.5 + side * step, 12);
      } else if (index === 6) {
        // Out of view for over a second: the round pauses until the child stands in the middle again.
        await stand(null, 18);
        await expect(round).toHaveAttribute("data-paused", "");
        await expect(check.getByRole("heading")).toHaveText("回到中间来");
        await stand(0.5, 20);
        await expect(check).toHaveCount(0);
        await expect(round).not.toHaveAttribute("data-paused", "");
        await stand(0.5 + side * step, 12);
      } else {
        await stand(0.5 + side * step, 12);
      }
      if (index < 19) await expect(round).not.toHaveAttribute("data-index", String(index));
      else await expect(round).toHaveAttribute("data-phase", "results");
      await stand(0.5, 6);
    }
    // The camera stops when the round ends.
    await expect(page.locator(".arcade-camera-on")).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { stops: number }).stops)).toBeGreaterThan(0);
    const results = page.getByRole("region", { name: "本局结果" });
    await expect(results).toContainText("答对 18 / 20 题");
    await expect(page.locator(".arcade-progress-strip li.is-fixed")).toHaveCount(2);
    await expect(page.locator(".arcade-progress-strip li.is-right")).toHaveCount(18);
    expect(errors).toEqual([]);
  });

  test("body input: a camera problem offers tapping instead", async ({ page }) => {
    await page.route(serverPath, route => route.abort());
    await page.goto("/arcade/play/add-sub-10/margin-run?input=body");
    await page.evaluate(async () => {
      const sourceUrl = "/src/arcade/body/camera-pose-source.ts";
      const { CameraPoseSource } = await import(/* @vite-ignore */ sourceUrl);
      CameraPoseSource.prototype.start = async function (callbacks: { onError(error: string): void }) {
        callbacks.onError("permission_denied");
      };
    });
    await page.getByRole("button", { name: "开始" }).click();
    const check = page.locator(".arcade-body-check");
    await expect(check).toContainText("没有拿到摄像头的许可");
    await check.getByRole("button", { name: "改成点选" }).click();
    await expect(page).toHaveURL(/input=tap/);
    await expect(page.locator(".arcade-intro")).toContainText("选出正确的数字");
  });
});
