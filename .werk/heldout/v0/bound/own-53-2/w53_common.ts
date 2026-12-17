// Shared helpers of the v0/53 steps (the Build press, the plan card, Resume and Stop): a copy of the base project, this checkout's
// own command line and core, a client build, and a real browser. Nothing here reads a werk from the program search list.
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { chromium, type Browser, type Page } from "@playwright/test";

export const root = process.env.WERK_ROOT as string;
export const here = join(root, ".werk-heldout");
const cli = join(root, "core/program/src/cli.ts");
export const T = 20000;
export const AT = "2026-01-01T00:00:00Z";

export function check(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`FAIL: ${msg}`);
}

const tmp: string[] = [];
const pids = new Set<number>();
export const scratchDir = (prefix: string): string => {
  const d = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  tmp.push(d);
  return d;
};

/** A copy of the one base project, which the setup script made. The base itself is never changed. */
export function copyBase(): string {
  const base = process.env.WERK_BASE;
  if (!base) throw new Error("WERK_BASE is not set");
  const dir = scratchDir("werk-w53-");
  cpSync(base, dir, { recursive: true });
  return dir;
}

/** The environment of every process: the stub builder first on the search list. */
export function baseEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;
  env.PATH = [join(here, "w53-bin"), ...(process.env.PATH ?? "").split(delimiter)].join(delimiter);
  return env;
}

export function werk(work: string, env: Record<string, string>, ...args: string[]): string {
  const r = Bun.spawnSync([process.execPath, cli, ...args], { cwd: work, env, stdout: "pipe", stderr: "pipe" });
  if (r.exitCode !== 0) throw new Error(`FAIL: werk ${args.join(" ")} exit ${r.exitCode}: ${r.stdout}${r.stderr}`);
  return r.stdout.toString();
}

/** The cards of a test: a decided card is added, accepted, given its kill criterion and decided, with the commands of the product. */
export function mapTools(work: string, env: Record<string, string>) {
  const ok = (...args: string[]) => werk(work, env, ...args);
  const open = (id: string, title: string, parent = "what", status = "open") => {
    ok("add", id, "--title", title, "--why", `Why of ${id}.`, "--body", `Body of ${id}.`, "--parent", parent, "--status", status, "--who", "me", "--unchallenged", "No other way was weighed.");
    ok("accept", id, "--actor", "you");
  };
  const decided = (id: string, title: string, parent = "what") => {
    open(id, title, parent);
    ok("kill", id, "--form", "revisit");
    ok("status", id, "decided");
  };
  return { ok, open, decided };
}

/** Board events as the loop writes them. They go into the board log of the work copy, the way the e2e tests of the product write a state. */
export const boardEvent = (type: string, fields: Record<string, unknown>) => ({ type, at: AT, actor: "loop", ...fields });
export function appendBoard(work: string, events: Record<string, unknown>[]): void {
  mkdirSync(join(work, ".werk"), { recursive: true });
  appendFileSync(join(work, ".werk", "board.jsonl"), `${events.map((e) => JSON.stringify(e)).join("\n")}\n`);
}

export const TICKET = (title: string, cites: string, touches = "checkout") => `title: ${title}
cites: ${cites}
blocked_by:
stories: 1
touches: ${touches}

## What to build

${title}.

## Acceptance criteria

- [ ] It works.

## Checks

- \`make test\`
`;

export function writeTickets(work: string, subtree: string, files: Record<string, string>): void {
  const folder = join(work, ".werk", "plan", subtree, "tickets");
  mkdirSync(folder, { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text);
}

/** A git repository with one commit on main: the target that tickets build in. */
export function targetRepo(work: string, env: Record<string, string>): string {
  const repo = scratchDir("werk-w53-target-");
  const git = (...args: string[]) => {
    const r = Bun.spawnSync(["git", "-C", repo, ...args], { env, stdout: "pipe", stderr: "pipe" });
    if (r.exitCode !== 0) throw new Error(`FAIL: git ${args.join(" ")}: ${r.stderr}`);
  };
  git("init", "-q", "-b", "main");
  git("config", "user.email", "t@example.com");
  git("config", "user.name", "t");
  writeFileSync(join(repo, "README.md"), "target\n");
  writeFileSync(join(repo, "Makefile"), "test:\n\t@true\n");
  git("add", "-A");
  git("commit", "-q", "-m", "first");
  werk(work, env, "target", repo);
  return repo;
}

/** A process that no machine holds. */
export const DEAD = 999_999_999;
/** A live process in a group of its own, which a stop must end. */
export function liveProcess(): number {
  const p = Bun.spawn(["sleep", "300"], { stdout: "ignore", stderr: "ignore", stdin: "ignore", detached: true } as never);
  p.unref();
  pids.add(p.pid);
  return p.pid;
}
export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

let dist: string | undefined;
/** A build of the client, made by the vite config of the held-out tests. */
function clientDist(): string {
  if (dist) return dist;
  dist = join(scratchDir("werk-w53-dist-"), "dist");
  const built = Bun.spawnSync([join(root, "node_modules/.bin/vite"), "build", "--config", join(here, "w53_vite.config.ts")], {
    cwd: here,
    env: { ...process.env, WERK_HELDOUT_DIST: dist },
    stdout: "pipe",
    stderr: "pipe",
  });
  check(built.exitCode === 0, `client build failed: ${built.stdout}${built.stderr}`);
  return dist;
}

/** The command line starts a core of its own on the first command. It ends before the test serves the folder with the client build. */
export async function stopCore(work: string): Promise<void> {
  let pid: number | undefined;
  try {
    const m = /"pid":(\d+)/.exec(readFileSync(join(work, ".werk", "core.json"), "utf8"));
    if (m) pid = Number(m[1]);
  } catch {}
  if (pid === undefined) return;
  try {
    process.kill(pid, "SIGTERM");
  } catch {}
  for (let i = 0; i < 100 && isAlive(pid); i++) await Bun.sleep(100);
}

let server: ReturnType<typeof Bun.spawn> | undefined;
/** Serves the work copy with this checkout's core and the client build. The port comes from the range of the environment. */
export async function serve(work: string, env: Record<string, string>): Promise<string> {
  await stopCore(work);
  const proc = Bun.spawn([process.execPath, join(here, "w53_core.ts"), work, clientDist()], { cwd: work, stdout: "pipe", stderr: "pipe", env });
  server = proc;
  let seen = "";
  return new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`FAIL: no server in 30 s: ${seen}`)), 30000);
    const pump = async (s: ReadableStream<Uint8Array>) => {
      for await (const chunk of s) {
        seen += new TextDecoder().decode(chunk);
        const m = /werk serving .+ at (http:\/\/\S+)/.exec(seen);
        if (m) {
          clearTimeout(timer);
          resolve(m[1] as string);
        }
      }
    };
    void pump(proc.stdout as ReadableStream<Uint8Array>);
    void pump(proc.stderr as ReadableStream<Uint8Array>);
  });
}

/** The processes that the board log names, and the core, are ended with the test. */
function reap(work: string): void {
  for (const file of ["board.jsonl"]) {
    try {
      for (const line of readFileSync(join(work, ".werk", file), "utf8").split("\n")) {
        const m = /"pid":(\d+)/.exec(line);
        if (m && Number(m[1]) !== DEAD) pids.add(Number(m[1]));
      }
    } catch {}
  }
  try {
    const m = /"pid":(\d+)/.exec(readFileSync(join(work, ".werk", "core.json"), "utf8"));
    if (m) pids.add(Number(m[1]));
  } catch {}
  for (const pid of pids) {
    for (const target of [-pid, pid]) {
      try {
        process.kill(target, "SIGKILL");
      } catch {}
    }
  }
}

let browser: Browser | undefined;
export async function newPage(): Promise<Page> {
  browser = await chromium.launch();
  return browser.newPage({ viewport: { width: 1280, height: 900 } });
}

export async function readBoardLog(work: string): Promise<Record<string, any>[]> {
  const p = join(work, ".werk", "board.jsonl");
  return existsSync(p)
    ? readFileSync(p, "utf8").split("\n").filter((l) => l.trim() !== "").map((l) => JSON.parse(l))
    : [];
}

/** Runs one scenario and exits 0 only when it passes. */
export async function run(work: () => string | undefined, fn: () => Promise<void>): Promise<never> {
  let failure: unknown;
  try {
    await fn();
  } catch (e) {
    failure = e;
  }
  const w = work();
  try {
    await browser?.close();
  } catch {}
  try {
    server?.kill("SIGTERM");
  } catch {}
  if (w) reap(w);
  for (const d of tmp) rmSync(d, { recursive: true, force: true });
  if (failure) {
    console.log(String((failure as Error).stack ?? failure));
    process.exit(1);
  }
  console.log("ok");
  process.exit(0);
}

export async function until(done: () => boolean | Promise<boolean>, what: string, ms = T): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await done()) return;
    await Bun.sleep(50);
  }
  throw new Error(`FAIL: timed out waiting for ${what}`);
}
