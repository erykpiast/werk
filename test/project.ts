// The test harness of a project. See #how-test-store.
// A fresh temporary folder with a git repository and a new map, removed when the test ends,
// also when the test fails.
import { afterEach, beforeEach } from "bun:test";
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCli } from "../server/cli/run";
import { createMap } from "../server/map/create";
import { LOG_FILE, MAP_FOLDER } from "../server/map/store";

const mainFile = join(import.meta.dirname, "..", "server", "cli", "main.ts");

export type Project = {
  dir: string;
  logPath: string;
  /** Runs the werk command line in a folder of the project (the project folder by default). */
  run: (argv: string[], cwd?: string) => { code: number; out: string; err: string };
  /**
   * Runs the same command line in this process, for the setup of a seed that would cost many
   * process starts. It holds the same exit code and text as `run`.
   */
  call: (argv: string[]) => Promise<{ code: number; out: string; err: string }>;
  /** A folder inside the project, made when asked. */
  sub: (...path: string[]) => string;
};

/** A folder that holds no map, outside every project, for a test that needs none. */
export function makeBare(): { dir: string; remove: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "werk-bare-"));
  return { dir, remove: () => rmSync(dir, { recursive: true, force: true }) };
}

/** Makes a project. The caller removes `dir` when the test ends; a failure here removes it. */
export async function makeProject(): Promise<Project> {
  const dir = mkdtempSync(join(tmpdir(), "werk-project-"));
  try {
    const git = Bun.spawnSync(["git", "init", "--quiet"], { cwd: dir });
    if (git.exitCode !== 0) throw new Error(`git init failed: ${git.stderr.toString()}`);
    await createMap(dir);
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
  return {
    dir,
    logPath: join(dir, MAP_FOLDER, LOG_FILE),
    run(argv, cwd = dir) {
      const run = Bun.spawnSync([process.execPath, mainFile, ...argv], { cwd });
      return { code: run.exitCode, out: run.stdout.toString(), err: run.stderr.toString() };
    },
    async call(argv) {
      const out: string[] = [];
      const err: string[] = [];
      const code = await runCli(
        argv,
        { out: (t) => out.push(t), err: (t) => err.push(t) },
        { cwd: dir },
      );
      return { code, out: out.join("\n"), err: err.join("\n") };
    },
    sub(...path) {
      const folder = join(dir, ...path);
      mkdirSync(folder, { recursive: true });
      return folder;
    },
  };
}

export function removeProject(project: Project): void {
  rmSync(project.dir, { recursive: true, force: true });
}

export function projectExists(project: Project): boolean {
  return existsSync(project.dir);
}

/** Registers a fresh project for each test of the file and removes it after the test, pass or fail. */
export function freshProject(): Project {
  const current = {} as Project;
  let made: Project | undefined;
  beforeEach(async () => {
    made = await makeProject();
    Object.assign(current, made);
  });
  afterEach(() => {
    if (made) removeProject(made);
    made = undefined;
  });
  return current;
}

const seeds = new Map<string, string>();
process.on("exit", () => {
  for (const dir of seeds.values()) rmSync(dir, { recursive: true, force: true });
});

function restoreSeed(project: Project, key: string): boolean {
  const cached = seeds.get(key);
  if (!cached) return false;
  const map = join(project.dir, MAP_FOLDER);
  rmSync(map, { recursive: true, force: true });
  cpSync(cached, map, { recursive: true });
  return true;
}

function keepSeed(project: Project, key: string): void {
  const copy = mkdtempSync(join(tmpdir(), "werk-seed-"));
  cpSync(join(project.dir, MAP_FOLDER), copy, { recursive: true });
  seeds.set(key, copy);
}

/**
 * Builds a base map once per key and copies it into each test's fresh project, so the cases
 * of one file share a slow setup instead of repeating it. `build` runs on the project the
 * first time only.
 */
export function seeded(project: Project, key: string, build: () => void): void {
  if (restoreSeed(project, key)) return;
  build();
  keepSeed(project, key);
}

/** The same as `seeded`, for a build that awaits `project.call`. */
export async function seededAsync(
  project: Project,
  key: string,
  build: () => Promise<void>,
): Promise<void> {
  if (restoreSeed(project, key)) return;
  await build();
  keepSeed(project, key);
}
