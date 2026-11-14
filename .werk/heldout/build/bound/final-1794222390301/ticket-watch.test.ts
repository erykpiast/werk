import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openBoard } from "../server/board/store";
import { loadEventTypes } from "../server/map/load-events";
import { scanLog } from "../server/ticket/card-version";

setDefaultTimeout(90000);
const base = process.env.WERK_BASE as string;
const main = join(import.meta.dirname, "..", "server", "cli", "main.ts");
const first = Number(process.env.WERK_PORT_FIRST);
const last = Number(process.env.WERK_PORT_LAST);

function copyBase(): string {
  const dir = mkdtempSync(join(tmpdir(), "werk-heldout-tw-"));
  cpSync(base, dir, { recursive: true });
  return dir;
}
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
    ? readFileSync(boardFile(d), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l))
    : [];
const marks = (d: string, id?: string) =>
  boardEvents(d).filter((e) => e.type === "ticket_marked" && (id === undefined || e.id === id));
const moves = (d: string, id: string) => boardEvents(d).filter((e) => e.type === "ticket_moved" && e.id === id);
const column = (d: string, id: string) => {
  const m = new RegExp(`^${id}\\s+(\\w+)(?: \\(archived\\))?(?:\\s\\s(.*?))?\\s\\s`, "m").exec(werk(d, "ticket", "list").out);
  return m?.[1];
};
const listLine = (d: string, id: string) =>
  werk(d, "ticket", "list").out.split("\n").find((l) => l.startsWith(`${id} `)) ?? "";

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
/** A ready ticket that cites the cards, planned against the log as it is now. */
const plan = (dir: string, id: string, cites: string[]) =>
  emit(dir, { type: "ticket_planned", id, title: `Ticket ${id}`, blocked_by: [], cards: Object.fromEntries(cites.map((c) => [c, logLines(dir)])) });
const retitle = (dir: string, id: string) => {
  must(dir, "reopen", id);
  must(dir, "retitle", id, "Other words");
};

async function waitFor(fn: () => boolean, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return true;
    await sleep(150);
  }
  return fn();
}

type Server = { proc: ReturnType<typeof Bun.spawn>; port: number; stop: () => Promise<void> };
async function serve(dir: string): Promise<Server> {
  const start = first + Math.floor(Math.random() * (last - first + 1));
  for (let i = 0; i <= last - first; i++) {
    const port = first + ((start - first + i) % (last - first + 1));
    const proc = Bun.spawn([process.execPath, main, "serve", "--port", String(port)], { cwd: dir, stdout: "pipe", stderr: "pipe" });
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
    if (seen) {
      return {
        proc,
        port,
        stop: async () => {
          proc.kill("SIGTERM");
          await Promise.race([proc.exited, sleep(5000)]);
          proc.kill("SIGKILL");
        },
      };
    }
    proc.kill("SIGKILL");
  }
  throw new Error("no server could start in the port range");
}
const withDir = async (f: (dir: string) => Promise<void>) => {
  const dir = copyBase();
  const servers: Server[] = [];
  (globalThis as any).__servers = servers;
  try {
    await f(dir);
  } finally {
    for (const s of servers) await s.stop();
    rmSync(dir, { recursive: true, force: true });
  }
};
const start = async (dir: string) => {
  const s = await serve(dir);
  (globalThis as any).__servers.push(s);
  return s;
};

describe("06", () => {
  test("06.1", async () =>
    withDir(async (dir) => {
      card(dir, "app-login");
      await plan(dir, "build/1", ["app-login"]);
      expect(column(dir, "build/1")).toBe("ready");
      retitle(dir, "app-login");
      expect(marks(dir)).toHaveLength(0);
      await start(dir);
      expect(await waitFor(() => column(dir, "build/1") === "blocked")).toBe(true);
      const line = listLine(dir, "build/1");
      expect(line).toContain("#app-login");
      expect(line).toContain("retitled");
      const m = marks(dir, "build/1");
      expect(m).toHaveLength(1);
      expect(realpathSync(m[0].seen.log)).toBe(realpathSync(logFile(dir)));
      expect(m[0].seen.events).toBe(logLines(dir));
      expect(m[0].seen.cards).toBe(scanLog(readFileSync(logFile(dir), "utf8")).cards);
    }));

  test("06.2", async () =>
    withDir(async (dir) => {
      card(dir, "app-login");
      card(dir, "app-other");
      await plan(dir, "build/1", ["app-login"]);
      await plan(dir, "build/2", ["app-other"]);
      await start(dir);
      await sleep(1500);
      const before = boardEvents(dir).length;
      must(dir, "say", "app-login", "a note", "--actor", "you");
      await sleep(2000);
      expect(column(dir, "build/1")).toBe("ready");
      expect(column(dir, "build/2")).toBe("ready");
      expect(boardEvents(dir)).toHaveLength(before);

      must(dir, "reopen", "app-login");
      must(dir, "edit", "app-login", "--body", "A new body.");
      expect(await waitFor(() => column(dir, "build/1") === "blocked")).toBe(true);
      const reason = listLine(dir, "build/1");
      expect(reason).toContain("#app-login");
      expect(reason).toMatch(/edit|body/i);
      expect(column(dir, "build/2")).toBe("ready");
      const markCount = marks(dir, "build/1").length;
      const movesBefore = moves(dir, "build/1").length;
      const eventsBefore = boardEvents(dir).length;

      must(dir, "say", "app-login", "another note", "--actor", "you");
      await sleep(2000);
      expect(marks(dir, "build/1")).toHaveLength(markCount);
      expect(moves(dir, "build/1")).toHaveLength(movesBefore);
      expect(boardEvents(dir)).toHaveLength(eventsBefore);
      expect(column(dir, "build/1")).toBe("blocked");
      expect(listLine(dir, "build/1")).toBe(reason);
    }));

  test("06.3", async () =>
    withDir(async (dir) => {
      card(dir, "app-login");
      card(dir, "app-billing");
      await plan(dir, "build/1", ["app-login", "app-billing"]);
      await plan(dir, "build/2", ["app-login"]);
      await emit(dir, { type: "ticket_moved", id: "build/2", to: "blocked", reason: "waits", actor: "agent" });
      await plan(dir, "build/3", ["app-login"]);
      for (const to of ["building", "merging", "done"]) await emit(dir, { type: "ticket_moved", id: "build/3", to, reason: "x", actor: "agent" });
      expect(column(dir, "build/3")).toBe("done");
      must(dir, "remove", "app-billing", "--actor", "you");
      must(dir, "reopen", "app-login");
      await start(dir);
      expect(await waitFor(() => column(dir, "build/1") === "blocked" && listLine(dir, "build/2").includes("#app-login"))).toBe(true);
      const one = listLine(dir, "build/1");
      expect(one).toMatch(/#app-login reopened/);
      expect(one).toMatch(/#app-billing removed/);
      const two = listLine(dir, "build/2");
      expect(column(dir, "build/2")).toBe("blocked");
      expect(two).toMatch(/#app-login reopened/);
      expect(two).not.toContain("app-billing");
      expect(column(dir, "build/3")).toBe("done");
    }));

  test("06.4", async () =>
    withDir(async (dir) => {
      card(dir, "app-login");
      await plan(dir, "build/1", ["app-login"]);
      const scratch = mkdtempSync(join(tmpdir(), "werk-heldout-scratch-"));
      try {
        writeFileSync(join(scratch, "log.jsonl"), readFileSync(logFile(dir)));
        appendFileSync(join(scratch, "log.jsonl"), `${JSON.stringify({ type: "reopened", id: "app-login", reason: "invalidated", why: "", date: "2026-01-01" })}\n`);
        appendFileSync(join(scratch, "log.jsonl"), `${JSON.stringify({ type: "retitled", id: "app-login", title: "Scratch words" })}\n`);
        const s = await start(dir);
        await sleep(1500);
        appendFileSync(join(scratch, "log.jsonl"), `${JSON.stringify({ type: "edited", id: "app-login", body: "scratch" })}\n`);
        await sleep(2000);
        expect(column(dir, "build/1")).toBe("ready");
        expect(marks(dir)).toHaveLength(0);
        expect(s.proc.exitCode).toBeNull();
        const res = await fetch(`http://127.0.0.1:${s.port}/`).catch(() => undefined);
        expect(res).toBeDefined();
      } finally {
        rmSync(scratch, { recursive: true, force: true });
      }
    }));

  test("06.5", async () =>
    withDir(async (dir) => {
      card(dir, "app-login");
      await plan(dir, "build/1", ["app-login"]);
      retitle(dir, "app-login");
      const s = await start(dir);
      expect(await waitFor(() => column(dir, "build/1") === "blocked")).toBe(true);
      await s.stop();
      const r = werk(dir, "ticket", "move", "build/1", "--to", "ready", "--reason", "looks fine");
      expect(r.code).not.toBe(0);
      expect(r.out + r.err).toContain("build/1");
      expect(column(dir, "build/1")).toBe("blocked");
      expect(moves(dir, "build/1").filter((e) => e.to === "ready")).toHaveLength(0);
    }));
});
