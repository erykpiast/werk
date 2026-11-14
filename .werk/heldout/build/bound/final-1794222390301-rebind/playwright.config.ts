import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  testMatch: /.*\.pw\.ts$/,
  reporter: "list",
  workers: 1,
  timeout: 90000,
  outputDir: "../.werk-heldout/pw-results",
  use: { headless: true },
});
