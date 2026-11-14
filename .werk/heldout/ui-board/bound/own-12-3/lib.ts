// Shared helpers of the held-out browser tests: a project copied from the base, the werk command line,
// a server on a port from the given range, the scripted fake agent, and a browser.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { cleanEnv } from "../test/clean-env";

export const root = join(import.meta.dirname, "..");
export const main = join(root, "server", "cli", "main.ts");
const fakeDir = join(root, "test", "fake-bin");
const base = (process.env.WERK_BASE ?? process.env.WERK_HELDOUT_BASE) as string;
const first = Number(process.env.WERK_PORT_FIRST);
const last = Number(process.env.WERK_PORT_LAST);
if (!base) throw new Error("WERK_BASE is not set");

const home = mkdtempSync(join(tmpdir(), "werk-held-home-"));
export const env = (extra: Record<string, string> = {}) => ({
  ...cleanEnv(process.env, home, fakeDir),
  ...extra,
});

export function assert(cond: unknown, message: string): asserts cond {
  if (!cond) throw new Error(`ASSERT: ${message}`);
}

export async function freePort(): Promise<number> {
  const span = last - first + 1;
  const start = Math.floor(Math.random() * span);
  for (let i = 0; i < span; i++) {
    const port = first + ((start + i) % span);
    const ok = await new Promise<boolean>((resolve) => {
      const s = createServer();
      s.once("error", () => resolve(false));
      s.listen(port, "127.0.0.1", () => s.close(() => resolve(true)));
    });
    if (ok) return port;
  }
  throw new Error("no free port in the range");
}

export type Project = ReturnType<typeof project>;

export function project() {
  const dir = mkdtempSync(join(tmpdir(), "werk-held-"));
  cpSync(base, dir, { recursive: true });
  const scriptDir = mkdtempSync(join(tmpdir(), "werk-held-script-"));
  const scriptPath = join(scriptDir, "script.json");
  const penv = () => env({ WERK_AGENT_SCRIPT: scriptPath });
  const run = (...argv: string[]) => {
    const r = Bun.spawnSync([process.execPath, main, ...argv], { cwd: dir, env: penv() });
    return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
  };
  const spawn = (...argv: string[]) =>
    Bun.spawn([process.execPath, main, ...argv], {
      cwd: dir,
      env: penv(),
      stdout: "pipe",
      stderr: "pipe",
    });
  const boardLog = join(dir, ".werk", "board.jsonl");
  const events = () => {
    try {
      return readFileSync(boardLog, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l) as Record<string, unknown>);
    } catch {
      return [];
    }
  };
  const append = (...evs: object[]) => {
    const { appendFileSync } = require("node:fs");
    appendFileSync(boardLog, `${evs.map((e) => JSON.stringify(e)).join("\n")}\n`);
  };
  const play = (script: object) => writeFileSync(scriptPath, JSON.stringify(script));
  const done = () => {
    rmSync(dir, { recursive: true, force: true });
    rmSync(scriptDir, { recursive: true, force: true });
  };
  return { dir, run, spawn, events, append, play, done, boardLog, scriptPath };
}

const result = {
  type: "result",
  total_cost_usd: 0.1,
  usage: { input_tokens: 1, output_tokens: 1 },
};
const edit = (path: string, content: string) => ({ edit: { path, content } });

export const SPEC = "## User stories\n\n1. As a person, I want the thing\n";
export const ticketText = (cites: string) =>
  [
    "title: A person gets the thing",
    `cites: ${cites}`,
    "blocked_by: ",
    "stories: 1",
    "touches: thing module",
    "",
    "## What to build",
    "",
    "A person gets the thing.",
    "",
    "## Acceptance criteria",
    "",
    "- [ ] The thing works.",
    "",
    "## Checks",
    "",
    "- `make test`",
    "",
  ].join("\n");

/** A script for a plan: the spec writer pauses `pause` ms, then the writers answer with two tickets. */
export function planScript(cites: string, pause = 0) {
  const tickets = {
    "tickets/01-thing.md": ticketText(cites),
    "tickets/02-other.md": ticketText(cites),
  };
  const ticketReply = [
    ...Object.entries(tickets).map(([p, c]) => edit(p, c)),
    edit("answers.json", "[]"),
    edit("dropped.json", "[]"),
    { event: result },
  ];
  return {
    roles: {
      "ticket-writer": { replies: [ticketReply, ticketReply, ticketReply] },
      "spec-writer": {
        replies: [
          [
            ...(pause > 0 ? [{ sleep: pause }] : []),
            edit("spec.md", SPEC),
            edit("answers.json", "[]"),
            { event: result },
          ],
        ],
      },
    },
  };
}

export async function until<T>(
  what: string,
  fn: () => T | Promise<T>,
  ms = 30000,
): Promise<NonNullable<T>> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = await fn();
    if (v) return v as NonNullable<T>;
    await Bun.sleep(100);
  }
  throw new Error(`timed out waiting for ${what}`);
}

export async function startServer(p: Project) {
  const port = await freePort();
  const proc = Bun.spawn([process.execPath, main, "serve", "--dev", "--port", String(port)], {
    cwd: p.dir,
    env: env(),
    stdout: "pipe",
    stderr: "pipe",
  });
  const url = `http://127.0.0.1:${port}`;
  await until(
    "the server",
    async () => {
      try {
        return (await fetch(`${url}/api/board`)).ok;
      } catch {
        return false;
      }
    },
    90000,
  );
  return {
    url,
    stop: async () => {
      proc.kill("SIGTERM");
      await Promise.race([proc.exited, Bun.sleep(5000)]);
      proc.kill("SIGKILL");
    },
  };
}

export async function browser() {
  return chromium.launch();
}

/** Runs `body` and exits 0 when it passes, 1 with the failure when it does not. */
export async function check(name: string, body: () => Promise<void>) {
  try {
    await body();
    console.log(`PASS ${name}`);
    process.exit(0);
  } catch (error) {
    console.error(`FAIL ${name}: ${error instanceof Error ? error.stack : error}`);
    process.exit(1);
  }
}

void mkdirSync;
void homedir;
