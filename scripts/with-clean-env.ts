// Runs a command in the cleaned test environment: bun scripts/with-clean-env.ts <command> [args]
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanEnv } from "../test/clean-env";

const home = mkdtempSync(join(tmpdir(), "werk-test-home-"));
const fakeDir = join(import.meta.dirname, "..", "test", "fake-bin");
const proc = Bun.spawn(process.argv.slice(2), {
  env: cleanEnv(process.env, home, fakeDir),
  stdio: ["inherit", "inherit", "inherit"],
});
const code = await proc.exited;
rmSync(home, { recursive: true, force: true });
process.exit(code);
