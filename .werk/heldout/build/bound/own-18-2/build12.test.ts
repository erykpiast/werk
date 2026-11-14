import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { foldBoard } from "../server/board/fold";
import { loadBoardEventTypes } from "../server/board/load-events";
import { foldLog } from "../server/map/fold";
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

const TICKET = `title: Show the thing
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

type Ctx = { dir: string; map: string; target: string; script: string; env: Record<string, string> };

function werk(c: Ctx, ...argv: string[]) {
  const r = Bun.spawnSync([process.execPath, main, ...argv], { cwd: c.dir, env: c.env });
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
}

async function setup(opts: { target?: boolean; replies?: object[][] } = {}): Promise<Ctx> {
  await loadBoardEventTypes();
  await loadEventTypes();
  const work = realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-b12-")));
  made.push(work);
  const dir = join(work, "p");
  cpSync(base, dir, { recursive: true });
  const target = join(work, "target");
  mkdirSync(target);
  git(target, "init", "--quiet", "-b", "main");
  writeFileSync(join(target, "Makefile"), "test:\n\t@test -f ok.txt || (echo NOT_OK_YET; exit 1)\n");
  git(target, "add", "-A");
  git(target, "commit", "--quiet", "-m", "base");
  const script = join(work, "script.json");
  writeFileSync(script, JSON.stringify({ roles: { builder: { replies: opts.replies ?? [] } } }));
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined && k !== "WERK_ROLE" && k !== "WERK_DEV" && !k.startsWith("npm_")) env[k] = v;
  }
  env.PATH = `${fakeBin}:${process.env.PATH}`;
  env.WERK_AGENT_SCRIPT = script;
  env.WERK_GIT_PAUSE_MS = "1";
  const c: Ctx = { dir, map: join(dir, ".werk"), target, script, env };
  // A decided-looking real card with one rejected option, made through the command line.
  const add = werk(c, "add", "a", "--title", "The thing is made", "--why", "A reason.", "--status", "open", "--who", "me");
  if (add.code !== 0) throw new Error(`add: ${add.err}`);
  werk(c, "add", "a:opt0", "--kind", "option", "--title", "Skip the thing", "--why_not", "It leaves ok.txt out.");
  werk(c, "link", "a:opt0", "a", "--type", "alternative_to");
  const acc = werk(c, "accept", "a", "--actor", "you");
  if (acc.code !== 0) throw new Error(`accept: ${acc.err}`);
  if (opts.target !== false) {
    const t = werk(c, "target", target);
    if (t.code !== 0) throw new Error(`target: ${t.err}${t.out}`);
  }
  const { openBoard } = await import("../server/board/store");
  const board = await openBoard(c.map);
  board.write([{ type: "ticket_planned", id: "app/1", title: "Show the thing" }]);
  const tickets = join(c.map, "plans", "app", "tickets");
  mkdirSync(tickets, { recursive: true });
  writeFileSync(join(tickets, "01-thing.md"), TICKET);
  writeFileSync(join(c.map, "plans", "app", "spec.md"), "## User stories\n\n1. As a person, I want the thing\n");
  return c;
}

const boardOf = (c: Ctx) => readFileSync(join(c.map, "board.jsonl"), "utf8");
const boardEvents = (c: Ctx) =>
  boardOf(c).split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>);
const column = (c: Ctx) => foldBoard(boardOf(c)).board.tickets.get("app/1")?.column;
const launches = (c: Ctx) =>
  readFileSync(`${c.script}.launches.jsonl`, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const branches = (c: Ctx) => git(c.target, "branch", "--list", "werk-ticket/*");
const worktrees = (c: Ctx) => git(c.target, "worktree", "list").trim().split("\n");
const nodeCount = (c: Ctx) => foldLog(readFileSync(join(c.map, "log.jsonl"), "utf8")).map.nodes.size;

describe("12", () => {
  test("12.1 a build with no target refuses and changes nothing", async () => {
    const c = await setup({ target: false });
    expect(column(c)).toBe("ready");
    const r = werk(c, "build", "app/1");
    expect(r.code).toBe(1);
    expect((r.err + r.out).toLowerCase()).toContain("no target");
    expect(column(c)).toBe("ready");
    expect(boardEvents(c).filter((e) => e.type === "build_started")).toHaveLength(0);
  });

  test("12.2 a green first pass moves the ticket to merging", async () => {
    const c = await setup({ replies: [reply(edit("ok.txt", "yes\n"), edit("notes/extra.txt", "left\n"))] });
    const before = nodeCount(c);
    const r = werk(c, "build", "app/1");
    expect(r.err).toBe("");
    expect(r.code).toBe(0);
    const ev = boardEvents(c);
    const started = ev.filter((e) => e.type === "build_started");
    expect(started).toHaveLength(1);
    expect(started[0]?.cap).toBe(5);
    const recorded = ev.filter((e) => e.type === "pass_recorded");
    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toMatchObject({ pass: 1, result: "green" });
    const folded = foldLog(readFileSync(join(c.map, "log.jsonl"), "utf8"));
    expect(folded.map.nodes.size).toBe(before);
    const [id, obligation] = Object.entries(folded.map.obligations ?? {})[0] ?? [];
    expect(id).toStartWith("build-");
    expect(obligation).toMatchObject({ ticket: "app/1" });
    // the obligation was in the log when the builder ran
    const lines = readFileSync(join(c.map, "log.jsonl"), "utf8").split("\n").filter(Boolean);
    expect(lines.some((l) => l.includes("obligation_opened"))).toBe(true);
    expect(column(c)).toBe("merging");
    const reason = foldBoard(boardOf(c)).board.tickets.get("app/1")?.reason ?? "";
    expect(reason).toContain("werk-ticket/app/1");
    expect(git(c.target, "log", "--format=%s", "werk-ticket/app/1")).toContain("werk build app/1: pass 1");
    expect(git(c.target, "show", "werk-ticket/app/1:notes/extra.txt")).toBe("left\n");
    expect(worktrees(c)).toHaveLength(1);
    expect(branches(c)).toContain("werk-ticket/app/1");
  });

  test("12.2 obligation exists before the builder launches", async () => {
    const c = await setup({
      replies: [reply({ run: { command: 'grep -c obligation_opened "$WERK_LOG"' } }, edit("ok.txt", "y"))],
    });
    expect(werk(c, "build", "app/1").code).toBe(0);
    const ran = launches(c).find((l) => l.type === "run");
    expect(ran.out.trim()).toBe("1");
  });

  test("12.3 a red pass feeds its failure to a fresh pass that then goes green", async () => {
    const c = await setup({ replies: [reply({ run: { command: "pwd -P" } }), reply({ run: { command: "pwd -P" } }, edit("ok.txt", "yes\n"))] });
    const r = werk(c, "build", "app/1");
    expect(r.code).toBe(0);
    const all = launches(c);
    expect(all.filter((l) => l.type === "launch")).toHaveLength(2);
    const messages = all.filter((l) => l.type === "message");
    expect(messages).toHaveLength(2);
    expect(messages[0].text.startsWith("/implement")).toBe(true);
    expect(messages[1].text).toContain("NOT_OK_YET");
    expect(messages[1].text.startsWith("/implement")).toBe(true);
    expect(messages[1].text).toContain("Show the thing");
    expect(messages[1].text).toContain("ok.txt exists.");
    expect(messages[1].text).toContain("#a");
    expect(messages[1].text).toContain("Rejected: Skip the thing");
    expect(messages[1].text).toContain("It leaves ok.txt out.");
    expect(messages[1].text).toContain("obligation");
    const cwds = all.filter((l) => l.type === "run").map((l) => String(l.out).trim());
    expect(cwds).toHaveLength(2);
    expect(cwds[0]).toBe(cwds[1]);
    expect(cwds[0]).not.toBe(c.target);
    expect(column(c)).toBe("merging");
  });

  test("12.4 a builder that never passes the check ends the build at the cap", async () => {
    const c = await setup({ replies: [reply(), reply(), reply(), reply(), reply(), reply()] });
    const r = werk(c, "build", "app/1");
    expect(r.code).toBe(1);
    const ev = boardEvents(c);
    expect(ev.filter((e) => e.type === "pass_recorded")).toHaveLength(5);
    expect(launches(c).filter((l) => l.type === "launch")).toHaveLength(5);
    const ended = ev.filter((e) => e.type === "build_ended");
    expect(ended).toHaveLength(1);
    expect(String(ended[0]?.reason)).toContain("retry cap");
    expect(column(c)).toBe("ready");
    expect(foldBoard(boardOf(c)).board.tickets.get("app/1")?.reason).toContain("retry cap");
    expect(worktrees(c)).toHaveLength(1);
    expect(branches(c)).toContain("werk-ticket/app/1");
  });
});
