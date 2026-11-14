import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openBoard } from "../server/board/store";
import { loadEventTypes } from "../server/map/load-events";

setDefaultTimeout(120000);
const base = process.env.WERK_BASE as string;
const main = join(import.meta.dirname, "..", "server", "cli", "main.ts");
const first = Number(process.env.WERK_PORT_FIRST);
const last = Number(process.env.WERK_PORT_LAST);
const NEW_TITLE = "Sign in with a magic link";

const werk = (cwd: string, ...argv: string[]) => {
  const r = Bun.spawnSync([process.execPath, main, ...argv], { cwd });
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
};
const must = (cwd: string, ...argv: string[]) => {
  const r = werk(cwd, ...argv);
  if (r.code !== 0) throw new Error(`werk ${argv.join(" ")}: ${r.out}${r.err}`);
  return r;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const logFile = (d: string) => join(d, ".werk", "log.jsonl");
const boardFile = (d: string) => join(d, ".werk", "board.jsonl");
const logLines = (d: string) => readFileSync(logFile(d), "utf8").split("\n").filter(Boolean).length;
const boardEvents = (d: string): Record<string, any>[] =>
  existsSync(boardFile(d))
    ? readFileSync(boardFile(d), "utf8")
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l))
    : [];
const marks = (d: string, id?: string) =>
  boardEvents(d).filter((e) => e.type === "ticket_marked" && (id === undefined || e.id === id));
const moves = (d: string, id: string) =>
  boardEvents(d).filter((e) => e.type === "ticket_moved" && e.id === id);
const listLine = (d: string, id: string) =>
  werk(d, "ticket", "list")
    .out.split("\n")
    .find((l) => l.startsWith(`${id} `)) ?? "";
const column = (d: string, id: string) => listLine(d, id).split(/\s+/)[1];

async function emit(dir: string, ...events: Record<string, unknown>[]) {
  await loadEventTypes();
  const store = await openBoard(join(dir, ".werk"));
  store.write(events);
}
function card(dir: string, id: string) {
  must(dir, "add", id, "--title", `Card ${id}`, "--why", "w", "--parent", "what", "--who", "me");
  must(dir, "accept", id, "--actor", "you");
  must(dir, "kill", id, "--form", "revisit");
  must(dir, "status", id, "decided");
}
const plan = (dir: string, id: string, cites: string[]) =>
  emit(dir, {
    type: "ticket_planned",
    id,
    title: `Ticket ${id}`,
    blocked_by: [],
    cards: Object.fromEntries(cites.map((c) => [c, logLines(dir)])),
  });
const startRun = (dir: string, run: string, subtree: string) =>
  emit(dir, { type: "run_started", run, subtree, pid: process.pid, stamp: { commit: "abc" } });
const endRun = (dir: string, run: string) =>
  emit(dir, { type: "run_ended", run, how: "finished", reason: "every ticket merged" });
const retitle = (dir: string, id: string) => {
  must(dir, "reopen", id);
  must(dir, "retitle", id, NEW_TITLE);
};
async function waitFor(fn: () => boolean, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return true;
    await sleep(150);
  }
  return fn();
}

type Server = { proc: ReturnType<typeof Bun.spawn>; stop: () => Promise<void> };
async function serve(dir: string): Promise<Server> {
  const start = first + Math.floor(Math.random() * (last - first + 1));
  for (let i = 0; i <= last - first; i++) {
    const port = first + ((start - first + i) % (last - first + 1));
    const proc = Bun.spawn([process.execPath, main, "serve", "--port", String(port)], {
      cwd: dir,
      stdout: "pipe",
      stderr: "pipe",
    });
    const seen = await new Promise<boolean>((resolve) => {
      let text = "";
      const t = setTimeout(() => resolve(false), 20000);
      (async () => {
        for await (const chunk of proc.stdout as ReadableStream<Uint8Array>) {
          text += new TextDecoder().decode(chunk);
          if (text.includes("serving on")) {
            clearTimeout(t);
            resolve(true);
            return;
          }
        }
        clearTimeout(t);
        resolve(false);
      })();
    });
    if (seen)
      return {
        proc,
        stop: async () => {
          proc.kill("SIGTERM");
          await Promise.race([proc.exited, sleep(5000)]);
          proc.kill("SIGKILL");
        },
      };
    proc.kill("SIGKILL");
  }
  throw new Error("no server could start in the port range");
}
const withDir = async (f: (dir: string, start: () => Promise<Server>) => Promise<void>) => {
  const dir = mkdtempSync(join(tmpdir(), "werk-heldout-b31-"));
  cpSync(base, dir, { recursive: true });
  const servers: Server[] = [];
  try {
    await f(dir, async () => {
      const s = await serve(dir);
      servers.push(s);
      return s;
    });
  } finally {
    for (const s of servers) await s.stop();
    rmSync(dir, { recursive: true, force: true });
  }
};

describe("31", () => {
  test("31.1", () =>
    withDir(async (dir, start) => {
      card(dir, "app-login");
      await plan(dir, "app/01", ["app-login"]);
      await startRun(dir, "r1", "app");
      expect(column(dir, "app/01")).toBe("ready");
      await start();
      await sleep(1500);
      retitle(dir, "app-login");
      await sleep(3000);
      expect(column(dir, "app/01")).toBe("ready");
      expect(marks(dir, "app/01")).toHaveLength(0);
      expect(listLine(dir, "app/01")).not.toContain("app-login");
      expect(listLine(dir, "app/01")).not.toMatch(/cited|retitled/);
    }));

  test("31.2", () =>
    withDir(async (dir, start) => {
      card(dir, "app-login");
      await plan(dir, "app/01", ["app-login"]);
      await startRun(dir, "r1", "app");
      await start();
      await sleep(1500);
      retitle(dir, "app-login");
      await sleep(3000);
      expect(column(dir, "app/01")).toBe("ready");
      await endRun(dir, "r1");
      must(dir, "say", "app-login", "a note", "--actor", "you");
      expect(await waitFor(() => column(dir, "app/01") === "blocked")).toBe(true);
      const line = listLine(dir, "app/01");
      expect(line).toContain("app-login");
      expect(line).toContain(NEW_TITLE);
      const r = werk(dir, "ticket", "move", "app/01", "--to", "ready", "--reason", "looks fine");
      expect(r.code).not.toBe(0);
      expect(column(dir, "app/01")).toBe("blocked");
      expect(moves(dir, "app/01").filter((e) => e.to === "ready")).toHaveLength(0);
    }));

  test("31.3", () =>
    withDir(async (dir, start) => {
      card(dir, "app-login");
      card(dir, "billing-plans");
      await plan(dir, "billing/01", ["billing-plans"]);
      await plan(dir, "app/01", ["app-login"]);
      await startRun(dir, "r1", "app");
      await start();
      await sleep(1500);
      retitle(dir, "billing-plans");
      retitle(dir, "app-login");
      expect(await waitFor(() => column(dir, "billing/01") === "blocked")).toBe(true);
      const line = listLine(dir, "billing/01");
      expect(line).toContain("billing-plans");
      expect(line).toContain(NEW_TITLE);
      await sleep(1500);
      expect(column(dir, "app/01")).toBe("ready");
    }));

  test("31.4", () =>
    withDir(async (dir, start) => {
      card(dir, "app-login");
      await plan(dir, "app/01", ["app-login"]);
      await startRun(dir, "r1", "app");
      await start();
      await sleep(1500);
      must(dir, "say", "app-login", "a note", "--actor", "you");
      await sleep(2500);
      expect(column(dir, "app/01")).toBe("ready");
      await endRun(dir, "r1");
      must(dir, "say", "app-login", "another note", "--actor", "you");
      await sleep(2500);
      expect(column(dir, "app/01")).toBe("ready");
      expect(marks(dir)).toHaveLength(0);
      expect(moves(dir, "app/01").filter((e) => e.to !== "ready")).toHaveLength(0);
    }));
});
