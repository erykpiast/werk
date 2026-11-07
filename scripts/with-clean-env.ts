// Runs a command in the cleaned test environment: bun scripts/with-clean-env.ts <command> [args]
import { mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { cleanEnv } from "../test/clean-env";

const home = mkdtempSync(join(tmpdir(), "werk-test-home-"));
const fakeDir = join(import.meta.dirname, "..", "test", "fake-bin");

// Tool caches default to a folder under HOME, so an empty HOME hides them.
// Point them at the real folders before HOME is replaced.
const realHome = process.env.HOME ?? homedir();
const browsers =
  process.platform === "darwin"
    ? join(realHome, "Library", "Caches", "ms-playwright")
    : join(realHome, ".cache", "ms-playwright");
const env = cleanEnv(process.env, home, fakeDir);
env.PLAYWRIGHT_BROWSERS_PATH ??= browsers;
env.BUN_INSTALL_CACHE_DIR ??= join(realHome, ".bun", "install", "cache");

const proc = Bun.spawn(process.argv.slice(2), {
  env,
  stdio: ["inherit", "inherit", "inherit"],
});
const code = await proc.exited;
rmSync(home, { recursive: true, force: true });
process.exit(code);
