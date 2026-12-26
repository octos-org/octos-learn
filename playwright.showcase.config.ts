import { defineConfig } from "@playwright/test";

const port = 5174;
const baseURL = `http://127.0.0.1:${port}`;
export default defineConfig({
  testDir: "./tests",
  testMatch: ["web-showcase.spec.ts", "guest-lessons.spec.ts"],
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  webServer: {
    command: `pnpm exec vite --host 127.0.0.1 --port ${port} --strictPort`,
    url: baseURL,
    env: { OCTOS_TRIAL_LLM_API_KEY: "", OCTOS_API_TARGET: "http://127.0.0.1:5199" },
    reuseExistingServer: false,
  },
  use: { baseURL, locale: "zh-CN", hasTouch: true, screenshot: "only-on-failure" },
});
