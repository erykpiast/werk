import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "@playwright/test";

export default defineConfig({
	testDir: ".",
	testMatch: "hv-*.e2e.ts",
	workers: 1,
	timeout: 240_000,
	outputDir: join(tmpdir(), `hv-pw-${process.pid}`),
	reporter: "line",
	expect: { timeout: 15_000 },
});
