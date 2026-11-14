import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { foldBoard } from "../server/board/fold";
import { loadBoardEventTypes } from "../server/board/load-events";
import { openBoard } from "../server/board/store";
import { loadEventTypes } from "../server/map/load-events";

setDefaultTimeout(120000);
const base = process.env.WERK_BASE as string;
const root = join(import.meta.dirname, "..");
const main = join(root, "server", "cli", "main.ts");
const fakeBin = join(root, "test", "fake-bin");
const made: string[] = [];
afterAll(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});

const TICKET = `title: Slow ticket
cites: a
blocked_by:
stories: 1
touches: thing

## What to build

Make ok.txt exist.

## Acceptance criteria

- [ ] ok.txt exists.

## Checks

- \`make test\`
`;
const git = (cwd: string, ...args: string[]) => {
  const r = Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd });
  if (r.exitCode !== 0) throw new Error(r.stderr.toString());
  return r.stdout.toString();
};
const result = { type: "result", total_cost_usd: 0.1, usage: { input_tokens: 1, output_tokens: 1 } };
const reply = (...steps: object[]) => [...steps, { event: result }];
const edit = (path: string, content: string) => ({ edit: { path, content } });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(done: () => boolean, ms = 30000) {
  const end = Date.now() + ms;
  while (!done()) {
    if (Date.now() > end) throw new Error("timed out waiting");
    await wait(25);
  }
}

type Ctx = { work: string; dir: string; map: string; target: string; script: string; env: Record<string, string> };

async function setup(replies: object[][], makefile = "test:\n\t@test -f ok.txt || (echo NOT_OK_YET; exit 1)\n"): Promise<Ctx> {
  await loadBoardEventTypes();
  await loadEventTypes();
  const work = realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-b19-")));
  made.push(work);
  const dir = join(work, "p");
  cpSync(base, dir, { recursive: true });
  const target = join(work, "target");
  mkdirSync(target);
  git(target, "init", "--quiet", "-b", "main");
  writeFileSync(join(target, "Makefile"), makefile);
  git(target, "add", "-A");
  git(target, "commit", "--quiet", "-m", "base");
  const script = join(work, "script.json");
  writeFileSync(script, JSON.stringify({ roles: { builder: { replies } } }));
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined && k !== "WERK_ROLE" && k !== "WERK_DEV" && !k.startsWith("npm_")) env[k] = v;
  }
  env.PATH = `${fakeBin}:${process.env.PATH}`;
  env.WERK_AGENT_SCRIPT = script;
  env.WERK_GIT_PAUSE_MS = "1";
  const c: Ctx = { work, dir, map: join(dir, ".werk"), target, script, env };
  const t = werk(c, "target", target);
  if (t.code !== 0) throw new Error(`target: ${t.err}${t.out}`);
  const board = await openBoard(c.map);
  board.write([{ type: "ticket_planned", id: "app/1", title: "Slow ticket" }]);
  const tickets = join(c.map, "plans", "app", "tickets");
  mkdirSync(tickets, { recursive: true });
  writeFileSync(join(tickets, "01-thing.md"), TICKET);
  writeFileSync(join(c.map, "plans", "app", "spec.md"), "## User stories\n\n1. As a person, I want the thing\n");
  return c;
}
function werk(c: Ctx, ...argv: string[]) {
  const r = Bun.spawnSync([process.execPath, main, ...argv], { cwd: c.dir, env: c.env });
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
}
const startBuild = (c: Ctx) =>
  Bun.spawn([process.execPath, main, "build", "app/1"], { cwd: c.dir, env: c.env, stdout: "pipe", stderr: "pipe" });
const boardText = (c: Ctx) => readFileSync(join(c.map, "board.jsonl"), "utf8");
const folded = (c: Ctx) => foldBoard(boardText(c));
const archive = (c: Ctx) => expect(werk(c, "ticket", "archive", "app/1", "--reason", "stop").code).toBe(0);
const launches = (c: Ctx) =>
  readFileSync(`${c.script}.launches.jsonl`, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const worktrees = (c: Ctx) => git(c.target, "worktree", "list").trim().split("\n");
const events = (c: Ctx) => boardText(c).split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, any>);

describe("19", () => {
  test("19.1 archiving a building ticket ends its build within two seconds", async () => {
    // An earlier pass is red and committed; the second pass is still running when the archive comes.
    const c = await setup([reply(edit("other.txt", "x\n")), [{ sleep: 60000 }]]);
    const proc = startBuild(c);
    await until(() => (boardText(c).match(/session_started/g) ?? []).length >= 2);
    const pids = [...boardText(c).matchAll(/"session_started"[^\n]*?"pid":(\d+)/g)].map((m) => Number(m[1]));
    const pid = pids[pids.length - 1];
    expect(() => process.kill(pid, 0)).not.toThrow();
    const before = git(c.target, "log", "--format=%s", "werk-ticket/app/1");
    archive(c);
    const at = Date.now();
    await proc.exited;
    expect(Date.now() - at).toBeLessThan(2000);
    const b = folded(c).board;
    expect(Object.values(b.builds ?? {})[0]).toMatchObject({ ended: "archived" });
    expect(() => process.kill(pid, 0)).toThrow();
    const after = git(c.target, "log", "--format=%s", "werk-ticket/app/1");
    expect(after).toBe(before);
    expect(after).toContain("pass 1");
    expect(after).not.toContain("pass 2");
    expect(worktrees(c)).toHaveLength(1);
    expect(git(c.target, "branch", "--list", "werk-ticket/*")).toContain("werk-ticket/app/1");
    const passes = events(c).filter((e) => e.type === "pass_recorded");
    expect(passes.map((p) => p.result)).toEqual(["red", "stopped"]);
    expect(passes[1].stoppedBy).toBe("archive");
  });

  test("19.2 archiving while checks run keeps the ticket out of merging", async () => {
    const work0 = mkdtempSync(join(tmpdir(), "werk-heldout-b19m-"));
    made.push(work0);
    const marker = join(work0, "checking");
    const c = await setup(
      [reply(edit("ok.txt", "yes\n"))],
      `test:\n\t@touch ${marker}; sleep 2; test -f ok.txt\n`,
    );
    const mainBefore = git(c.target, "rev-parse", "main").trim();
    const proc = startBuild(c);
    await until(() => existsSync(marker));
    archive(c);
    await proc.exited;
    const b = folded(c).board;
    expect(Object.values(b.builds ?? {})[0]).toMatchObject({ ended: "archived" });
    expect(b.tickets.get("app/1")).toMatchObject({ column: "building", archived: true });
    expect(events(c).some((e) => e.type === "ticket_moved" && e.to === "merging")).toBe(false);
    expect(git(c.target, "rev-parse", "main").trim()).toBe(mainBefore);
    expect(existsSync(join(c.target, "ok.txt"))).toBe(false);
  });

  test("19.4 a restored ticket builds again with no failure and no retry from the stopped pass", async () => {
    const c = await setup([reply(edit("other.txt", "x\n")), [{ sleep: 60000 }], reply(edit("ok.txt", "yes\n"))]);
    const proc = startBuild(c);
    await until(() => (boardText(c).match(/session_started/g) ?? []).length >= 2);
    archive(c);
    await proc.exited;
    const earlier = git(c.target, "rev-parse", "werk-ticket/app/1").trim();
    expect(werk(c, "ticket", "restore", "app/1", "--reason", "again").code).toBe(0);
    // A cap of 2: the stopped pass must not count, so the next build still has both passes.
    const r = werk(c, "build", "app/1", "--cap", "2");
    expect(r.err + r.out).toContain("green");
    expect(r.code).toBe(0);
    const messages = launches(c).filter((l) => l.type === "message");
    const first = messages[messages.length - 1].text as string;
    expect(first).not.toContain("NOT_OK_YET");
    expect(first).not.toMatch(/stopped|archiv/i);
    const builds = Object.values(folded(c).board.builds ?? {}) as any[];
    expect(builds[1]).toMatchObject({ ended: "green", passes: 1 });
    git(c.target, "merge-base", "--is-ancestor", earlier, "werk-ticket/app/1");
  });
});
