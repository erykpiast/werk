import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "@playwright/test";

export default defineConfig({
	testDir: ".",
	testMatch: "gk-*.e2e.ts",
	workers: 1,
	timeout: 120_000,
	outputDir: join(tmpdir(), `gk-pw-${process.pid}`),
	reporter: "line",
	expect: { timeout: 10_000 },
});
