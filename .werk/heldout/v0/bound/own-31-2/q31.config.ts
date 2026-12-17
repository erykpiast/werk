import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: import.meta.dirname,
  testMatch: ["q31.e2e.ts"],
  outputDir: mkdtempSync(join(tmpdir(), "werk-q31-out-")),
  workers: 1,
  timeout: 60000,
  reporter: "list",
  use: { browserName: "chromium", viewport: { width: 1280, height: 800 } },
});
