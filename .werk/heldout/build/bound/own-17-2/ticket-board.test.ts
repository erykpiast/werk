import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { appendFileSync, cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openBoard } from "../server/board/store";

setDefaultTimeout(60000);
const base = process.env.WERK_BASE as string;
const main = join(import.meta.dirname, "..", "server", "cli", "main.ts");

function copyBase(): string {
  const dir = mkdtempSync(join(tmpdir(), "werk-heldout-tb-"));
  cpSync(base, dir, { recursive: true });
  return dir;
}
const werk = (cwd: string, ...argv: string[]) => {
  const r = Bun.spawnSync([process.execPath, main, ...argv], { cwd });
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
};
const logPath = (dir: string) => join(dir, ".werk", "board.jsonl");
const lines = (dir: string) =>
  existsSync(logPath(dir)) ? readFileSync(logPath(dir), "utf8").split("\n").filter(Boolean).length : 0;
async function emit(dir: string, ...events: Record<string, unknown>[]) {
  const store = await openBoard(join(dir, ".werk"));
  store.write(events);
}
const plan = (dir: string, id: string, title = "A ticket", blocked_by: string[] = []) =>
  emit(dir, { type: "ticket_planned", id, title, blocked_by });
const move = (dir: string, id: string, to: string, reason = "r") =>
  emit(dir, { type: "ticket_moved", id, to, reason, actor: "agent" });
const withDir = async (f: (dir: string) => Promise<void>) => {
  const dir = copyBase();
  try {
    await f(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

describe("04", () => {
  test("04.1", async () =>
    withDir(async (dir) => {
      await plan(dir, "build/3");
      const m = werk(dir, "ticket", "move", "#build/3", "--to", "blocked", "--reason", "waits on the token refresh work", "--actor", "agent-1");
      expect(m.err + m.out).not.toContain("unknown actor");
      expect(m.code).toBe(0);
      const list = werk(dir, "ticket", "list");
      expect(list.out).toMatch(/build\/3\s+blocked\s+waits on the token refresh work/);
      const m2 = werk(dir, "ticket", "move", "build/3", "--to", "ready", "--reason", "back");
      expect(m2.code).toBe(0);
    }));

  test("04.2", async () =>
    withDir(async (dir) => {
      await plan(dir, "build/4");
      const before = lines(dir);
      const r = werk(dir, "ticket", "move", "build/4", "--to", "done", "--reason", "x", "--actor", "you");
      expect(r.code).toBe(1);
      expect(r.err).toContain("ready to done");
      expect(lines(dir)).toBe(before);
      expect(werk(dir, "ticket", "list").out).toMatch(/build\/4\s+ready/);
      appendFileSync(logPath(dir), `${JSON.stringify({ type: "ticket_moved", id: "build/4", from: "ready", to: "done", reason: "x", actor: "you" })}\n`);
      const list = werk(dir, "ticket", "list");
      expect(list.out).toMatch(/build\/4\s+ready/);
      expect(list.out).not.toMatch(/build\/4\s+done/);
    }));

  test("04.3", async () =>
    withDir(async (dir) => {
      await plan(dir, "build/5");
      await plan(dir, "build/9");
      expect(werk(dir, "ticket", "move", "build/5", "--to", "blocked", "--reason", "waits on the schema ticket").code).toBe(0);
      await plan(dir, "build/5", "New title", ["build/9"]);
      const out = werk(dir, "ticket", "list").out;
      expect(out).toMatch(/build\/5\s+blocked\s+waits on the schema ticket\s+New title/);
    }));

  test("04.4", async () =>
    withDir(async (dir) => {
      await plan(dir, "build/6", "Old title");
      await move(dir, "build/6", "building");
      await move(dir, "build/6", "merging");
      await move(dir, "build/6", "done");
      const before = lines(dir);
      await expect(plan(dir, "build/6", "New title")).rejects.toThrow();
      expect(lines(dir)).toBe(before);
      expect(werk(dir, "ticket", "list").out).toMatch(/build\/6\s+done\s+r?\s*Old title/);
    }));

  test("04.5", async () =>
    withDir(async (dir) => {
      await plan(dir, "build/7");
      await plan(dir, "build/8");
      await move(dir, "build/7", "building", "go");
      await move(dir, "build/8", "building", "go");
      await move(dir, "build/8", "merging", "go");
      const a = werk(dir, "ticket", "archive", "build/7", "--reason", "stop", "--actor", "you");
      expect(a.code).toBe(0);
      expect(werk(dir, "ticket", "list").out).toMatch(/build\/7\s+building \(archived\)\s+go/);
      let n = lines(dir);
      expect(werk(dir, "ticket", "archive", "build/7", "--reason", "again").code).toBe(1);
      expect(lines(dir)).toBe(n);
      expect(werk(dir, "ticket", "restore", "build/7", "--reason", "back", "--actor", "you").code).toBe(0);
      const out = werk(dir, "ticket", "list").out;
      expect(out).toMatch(/build\/7\s+building/);
      expect(out).not.toContain("(archived)");
      n = lines(dir);
      expect(werk(dir, "ticket", "restore", "build/7", "--reason", "again").code).toBe(1);
      expect(lines(dir)).toBe(n);
      const m = werk(dir, "ticket", "archive", "build/8", "--reason", "stop");
      expect(m.code).toBe(1);
      expect(m.err).toContain("merging ticket cannot be archived");
      expect(lines(dir)).toBe(n);
      expect(werk(dir, "ticket", "list").out).toMatch(/build\/8\s+merging/);
    }));

  test("04.6", async () =>
    withDir(async (dir) => {
      await plan(dir, "build/3");
      const n = lines(dir);
      const a = werk(dir, "ticket", "move", "#build/3/extra", "--to", "blocked", "--reason", "x");
      expect(a.code).toBe(1);
      expect(a.err + a.out).toMatch(/no ticket/);
      const b = werk(dir, "ticket", "archive", "#build/99", "--reason", "x");
      expect(b.code).toBe(1);
      expect(b.err + b.out).toMatch(/no ticket/);
      expect(lines(dir)).toBe(n);
    }));
});
