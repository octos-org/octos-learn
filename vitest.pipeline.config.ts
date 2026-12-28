import { defineConfig } from "vitest/config";
import unit from "./vitest.config";

export default defineConfig({
  resolve: unit.resolve,
  test: {
    environment: "jsdom",
    include: ["scripts/k12-flagship/*.test.mjs"],
    testTimeout: 30_000,
  },
});
