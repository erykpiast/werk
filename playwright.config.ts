import { defineConfig } from "@playwright/test";

const port = 5199;

export default defineConfig({
  testDir: ".",
  reporter: "list",
  testMatch: /.*\.e2e\.ts$/,
  outputDir: "test-results",
  use: { baseURL: `http://127.0.0.1:${port}` },
  webServer: {
    command: `bun scripts/e2e-server.ts ${port}`,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: false,
  },
});
