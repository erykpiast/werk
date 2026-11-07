// Runs before the first test of a unit run (bunfig.toml preload).
// Cleans the environment once, then makes Bun's spawn, program lookup and shell use it.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanEnv } from "./clean-env";

const fakeDir = join(import.meta.dirname, "fake-bin");
const home = mkdtempSync(join(tmpdir(), "werk-test-home-"));
process.on("exit", () => rmSync(home, { recursive: true, force: true }));

const clean = cleanEnv(process.env, home, fakeDir);
for (const name of Object.keys(process.env)) delete process.env[name];
Object.assign(process.env, clean);

// Bun reads the environment the process started with for these, not process.env.
const bun = Bun as unknown as Record<string, unknown>;
const spawn = Bun.spawn;
const spawnSync = Bun.spawnSync;
const which = Bun.which;
type SpawnArgs = [unknown, Record<string, unknown>?];

function withEnv(args: SpawnArgs): SpawnArgs {
  const [first, options] = args;
  if (Array.isArray(first)) return [first, { env: process.env, ...options }];
  return [{ env: process.env, ...(first as object) }];
}

bun.spawn = (...args: SpawnArgs) => (spawn as (...a: unknown[]) => unknown)(...withEnv(args));
bun.spawnSync = (...args: SpawnArgs) =>
  (spawnSync as (...a: unknown[]) => unknown)(...withEnv(args));
bun.which = (name: string, options?: { PATH?: string; cwd?: string }) =>
  which(name, { PATH: process.env.PATH, ...options });
Bun.$.env(process.env);
