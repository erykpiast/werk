// Helpers of the held-out steps of build/20: a real `werk build` process that a test kills,
// a real server on a port of the allowed range, and reads of the board log.
import { createServer } from "node:net";
import { writeFileSync } from "node:fs";
import {
  boardEvents,
  type Ctx,
  edit,
  git,
  main,
  okReply,
  pipelineEvents,
  setup,
} from "./lib-b2";

export { boardEvents, type Ctx, git, launches, okReply, setup, werk, cleanup } from "./lib-b2";

// Pass n of a build writes mode.txt; the Makefile fails when mode.txt exists, so the pass is red on its own code while the main line stays green.
export const MAKEFILE = `test:\n\t@if [ -f mode.txt ]; then echo "(fail) test"; exit 1; fi\n`;
export const code = (n: number) => okReply(edit("mode.txt", `code ${n}\n`));
// A pass that stays in the builder until a test kills the build process.
export const stays = () => [{ sleep: 300000 }];
export const GREEN = okReply(edit("ok.txt", "yes\n"));

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function until<T>(what: string, fn: () => T | undefined | false, ms = 60000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v as T;
    if (Date.now() > end) throw new Error(`timeout: ${what}`);
    await sleep(100);
  }
}

export async function freePort(): Promise<number> {
  const first = Number(process.env.WERK_PORT_FIRST);
  const last = Number(process.env.WERK_PORT_LAST);
  const offset = Math.floor(Math.random() * (last - first + 1));
  for (let i = 0; i <= last - first; i++) {
    const port = first + ((offset + i) % (last - first + 1));
    const ok = await new Promise<boolean>((res) => {
      const s = createServer();
      s.once("error", () => res(false));
      s.listen(port, "127.0.0.1", () => s.close(() => res(true)));
    });
    if (ok) return port;
  }
  throw new Error("no free port");
}

export const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

export const writeScript = (c: Ctx, replies: object[][]) =>
  writeFileSync(c.script, JSON.stringify({ roles: { builder: { replies } } }));

export const starts = (c: Ctx) => boardEvents(c).filter((e) => e.type === "build_started");
export const ends = (c: Ctx) => boardEvents(c).filter((e) => e.type === "build_ended");
export const passes = (c: Ctx) => boardEvents(c).filter((e) => e.type === "pass_recorded");

/** A project whose builder sleeps in its second pass; the first pass is red and commits to the branch. */
export const project = (prefix: string, replies: object[][]) =>
  setup(prefix, { makefile: MAKEFILE, builder: replies });

/** `werk build app/1` as a process of its own, like a person's terminal. */
export function startBuild(c: Ctx, cap = "5") {
  return Bun.spawn([process.execPath, main, "build", "app/1", "--cap", cap], {
    cwd: c.dir,
    env: c.env,
    stdout: "ignore",
    stderr: "ignore",
  });
}

export type Server = { port: number; proc: ReturnType<typeof Bun.spawn>; stop: () => Promise<void> };
export async function startServer(c: Ctx): Promise<Server> {
  const port = await freePort();
  const proc = Bun.spawn([process.execPath, main, "serve", "--dev", "--port", String(port)], {
    cwd: c.dir,
    env: c.env,
    stdout: "ignore",
    stderr: "ignore",
  });
  const end = Date.now() + 40000;
  for (;;) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/board`);
      if (res.status === 200) break;
    } catch {}
    if (Date.now() > end || proc.exitCode !== null) throw new Error("no server started");
    await sleep(200);
  }
  return {
    port,
    proc,
    async stop() {
      proc.kill("SIGTERM");
      await Promise.race([proc.exited, sleep(10000)]);
      proc.kill("SIGKILL");
    },
  };
}
export const boardView = async (s: Server) =>
  await (await fetch(`http://127.0.0.1:${s.port}/api/board`)).text();

/** Kills every agent and build process that a test left behind. */
export function reap(c: Ctx) {
  for (const e of boardEvents(c)) {
    if ((e.type === "session_started" || e.type === "build_started") && typeof e.pid === "number") {
      try {
        process.kill(e.pid, "SIGKILL");
      } catch {}
    }
  }
}
export { pipelineEvents };
