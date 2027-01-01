import { expect, test } from "@playwright/test";

test.use({ locale: "en-US" });

test.beforeEach(async ({ page }) => {
  await page.route("**/course-packs/embedded/catalog.json", route => route.fulfill({ status: 404 }));
  await page.route("**/api/trial/status", route => route.fulfill({ json: { enabled: false, active: false } }));
  await page.route("**/api/auth/status", route => route.fulfill({ json: {
    email_login_enabled: true, allow_self_registration: true, admin_token_login_enabled: true,
  } }));
  await page.route("**/api/learn/course-packs", route => route.fulfill({ json: {
    schemaVersion: 1, generatedAt: "2026-12-12T10:08:25.893Z", packs: [],
  } }));
});

test("all three sample lessons work without a session, provider, or saved progress", async ({ page }) => {
  const unexpected: string[] = [];
  page.on("request", request => {
    const url = new URL(request.url());
    if (request.method() !== "GET" || (url.pathname.startsWith("/api/")
      && !["/api/auth/status", "/api/learn/course-packs", "/api/trial/status"].includes(url.pathname))
      || (url.protocol.startsWith("http") && url.origin !== new URL(page.url()).origin && page.url() !== "about:blank")) {
      unexpected.push(url.pathname);
    }
  });
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "en-US");
  await expect(page.getByRole("navigation", { name: "Academy" }).getByRole("link", { name: "Atlas" })).toBeVisible();
  await expect(page.locator(".academy-hello")).toBeVisible();
  await expect(page.locator(".sample-choice")).toHaveCount(3);
  await expect(page.locator('a[href="mailto:yy@pitun.cc"]')).toBeVisible();
  await page.locator(".sample-choice").first().click();
  const slider = page.getByRole("slider");
  const curve = page.locator(".sample-plot .sample-graph g[stroke='var(--line)'] path");
  const initialCurve = await curve.getAttribute("d");
  await slider.press("ArrowLeft");
  await expect(curve).not.toHaveAttribute("d", initialCurve!);
  await expect(page.locator(".sample-tools")).toContainText("1.5 sin(x)");
  await page.getByTitle("Draw on the graph").click();
  const plot = (await page.locator(".sample-ink").boundingBox())!;
  await page.mouse.move(plot.x + 40, plot.y + 35);
  await page.mouse.down();
  await page.mouse.move(plot.x + 125, plot.y + 75, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator(".sample-ink path[d]")).toHaveCount(1);
  await page.getByTitle("Undo last stroke").click();
  await expect(page.locator(".sample-ink path[d]")).toHaveCount(0);
  await page.getByTitle("Reset example").click();
  await expect(slider).toHaveValue("2");
  for (const [steps, choice, next] of [
    [1, "It stayed the same", "Next sample"],
    [2, "y = (x + 2)²", "Next sample"],
    [3, "Four times as large", "Finish"],
  ] as const) {
    await slider.press("Home");
    for (let i = 0; i < steps; i++) await slider.press("ArrowRight");
    if (steps === 1) {
      await page.getByRole("button", { name: "It halved" }).click();
      await expect(page.getByText(/Try moving the slider again/)).toBeVisible();
    }
    await page.getByRole("button", { name: choice, exact: true }).click();
    await page.getByRole("button", { name: next, exact: true }).click();
  }
  await expect(page.locator(".sample-intro")).toBeVisible();
  expect(await page.evaluate(() => [localStorage.getItem("octos_session_token"),
    localStorage.getItem("octos_learning_sessions_v2:anonymous")])).toEqual([null, null]);
  expect(unexpected).toEqual([]);
  await page.getByRole("link", { name: "Ask the AI tutor" }).click();
  await page.getByRole("dialog").getByRole("link", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/login\?redirect=/);
  expect(new URL(page.url()).searchParams.get("redirect")).toBe("/board?new-board=1");
  await expect(page.getByRole("heading", { name: "Octos Learn", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Send code" })).toBeDisabled();
});

test.describe("mobile", () => {
  test.use({ locale: "zh-TW", viewport: { width: 390, height: 844 }, hasTouch: true });
  test("keeps the slider and drawing when switching languages, and saves the override", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
    await page.getByRole("button", { name: /从半径看面积/ }).tap();
    await page.getByRole("slider").tap();
    const before = await page.getByRole("slider").inputValue();
    expect(before).not.toBe("1");
    await page.getByTitle("在图上书写").tap();
    await page.locator(".sample-ink").tap();
    await page.getByRole("button", { name: "English" }).tap();
    await expect(page.getByRole("slider", { name: "Radius" })).toHaveValue(before);
    await expect(page.locator(".sample-ink path[d]")).toHaveCount(1);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", "en-US");
    await expect(page.getByRole("slider", { name: "Amplitude" })).toHaveValue("2");
    await expect(page.locator(".sample-ink path[d]")).toHaveCount(0);
  });
});
