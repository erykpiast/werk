import { defineConfig } from "@playwright/test";
import { mainPort, emptyPort as pickEmpty } from "./e2e/ports";

const port = mainPort();
// A second server on a new project: a folder with no map.
const emptyPort = pickEmpty();

export default defineConfig({
  // The root holds the product's e2e folder and the binder's held-out folder, so one run finds both.
  // See #how-test-heldout-folder.
  testDir: ".",
  reporter: "list",
  testMatch: /.*\.e2e\.ts$/,
  outputDir: "test-results",
  use: { baseURL: `http://127.0.0.1:${port}` },
  webServer: [
    {
      command: `bun scripts/e2e-server.ts ${port}`,
      url: `http://127.0.0.1:${port}`,
      reuseExistingServer: false,
    },
    {
      command: `bun scripts/e2e-server.ts ${emptyPort} empty`,
      url: `http://127.0.0.1:${emptyPort}`,
      reuseExistingServer: false,
    },
  ],
});
