import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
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

type Ctx = { work: string; dir: string; map: string; target: string; script: string; env: Record<string, string> };

function werk(c: Ctx, ...argv: string[]) {
  const r = Bun.spawnSync([process.execPath, main, ...argv], { cwd: c.dir, env: c.env });
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
}

async function setup(opts: { target?: boolean; replies?: object[][]; makefile?: (work: string) => string } = {}): Promise<Ctx> {
  await loadBoardEventTypes();
  await loadEventTypes();
  const work = realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-b12-")));
  made.push(work);
  const dir = join(work, "p");
  cpSync(base, dir, { recursive: true });
  const target = join(work, "target");
  mkdirSync(target);
  git(target, "init", "--quiet", "-b", "main");
  writeFileSync(join(target, "Makefile"), opts.makefile?.(work) ?? "test:\n\t@test -f ok.txt || (echo NOT_OK_YET; exit 1)\n");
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
  const c: Ctx = { work, dir, map: join(dir, ".werk"), target, script, env };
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


const sh = (cmd: string) => ({ run: { command: cmd } });
const gid = "git -c user.name=t -c user.email=t@t";
/** A builder step that moves the main line while the pass runs. */
const moveMain = (c: Ctx, name: string, content: string) =>
  sh(`cd '${c.target}' && printf '${content}' > ${name} && git add -A && ${gid} commit --quiet -m moved`);
const logMake = (work: string, needs: string[]) =>
  `test:\n\t@echo "RUN $$(ls | tr '\\n' ' ')" >> '${work}/checks.log'; ${needs.map((n) => `test -f ${n}`).join(" && ")} || (echo NOT_OK_YET; exit 1)\n`;
const checkRuns = (c: Ctx) => {
  try {
    return readFileSync(join(c.work, "checks.log"), "utf8").split("\n").filter(Boolean);
  } catch {
    return [];
  }
};
const commitInTarget = (c: Ctx, files: Record<string, string>) => {
  for (const [n, t] of Object.entries(files)) writeFileSync(join(c.target, n), t);
  git(c.target, "add", "-A");
  git(c.target, "commit", "--quiet", "-m", "target setup");
};

describe("13", () => {
  test("13.1 a pass checks a tree that holds the main line's new commit and shows the tip merge", async () => {
    const c = await setup({ makefile: (w) => logMake(w, ["ok.txt", "extra.txt"]) });
    writeFileSync(c.script, JSON.stringify({ roles: { builder: { replies: [reply(edit("ok.txt", "yes\n"), moveMain(c, "extra.txt", "x"))] } } }));
    const r = werk(c, "build", "app/1");
    expect(r.code).toBe(0);
    const runs = checkRuns(c);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toContain("extra.txt");
    const mainSha = git(c.target, "rev-parse", "main").trim();
    git(c.target, "merge-base", "--is-ancestor", mainSha, "werk-ticket/app/1");
    expect(git(c.target, "log", "--merges", "--format=%s", "werk-ticket/app/1").trim()).not.toBe("");
    // the diff against the main line shows only the ticket's own files
    const own = git(c.target, "diff", "--name-only", "main...werk-ticket/app/1").trim().split("\n").sort();
    expect(own).toEqual(["ok.txt"]);
    // the pipeline view: a record of the tip merge, before the check record
    const pipelineFile = join(c.map, "pipeline.jsonl");
    const pipeline = existsSync(pipelineFile) ? readFileSync(pipelineFile, "utf8") : "";
    const all = `${pipeline}\n${boardOf(c)}`.toLowerCase();
    expect(all).toMatch(/tip|merged the main line|main line/);
    const steps = pipeline.split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((e) => e.type === "step_started").map((e) => e.step as string);
    const tipAt = steps.indexOf("merge main line tip");
    const checkAt = steps.findIndex((s) => s.startsWith("check"));
    expect(tipAt).toBeGreaterThanOrEqual(0);
    expect(checkAt).toBeGreaterThan(tipAt);
  });

  test("13.2 two tickets that each add a line to the end of a list keep both lines", async () => {
    const c = await setup({ makefile: (w) => logMake(w, ["ok.txt"]) });
    commitInTarget(c, { "list.txt": "one\ntwo\nthree\n" });
    writeFileSync(
      c.script,
      JSON.stringify({
        roles: {
          builder: {
            replies: [
              reply(edit("ok.txt", "yes\n"), edit("list.txt", "one\ntwo\nthree\nours\n"), moveMain(c, "list.txt", "one\\ntwo\\nthree\\ntheirs\\n")),
            ],
          },
        },
      }),
    );
    const r = werk(c, "build", "app/1");
    expect(r.code).toBe(0);
    expect(git(c.target, "show", "werk-ticket/app/1:list.txt")).toBe("one\ntwo\nthree\nours\ntheirs\n");
    expect(launches(c).filter((l) => l.type === "launch")).toHaveLength(1);
    const ev = boardEvents(c).filter((e) => e.type === "pass_recorded");
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ result: "green" });
    const runs = checkRuns(c);
    expect(runs).toHaveLength(1);
  });

  test("13.3 a line changed on both sides fails the pass, leaves the merge open, runs no check, and shows in the next brief", async () => {
    const c = await setup({ makefile: (w) => logMake(w, ["ok.txt"]) });
    commitInTarget(c, { "list.txt": "one\ntwo\nthree\n" });
    writeFileSync(
      c.script,
      JSON.stringify({
        roles: {
          builder: {
            replies: [
              reply(edit("ok.txt", "yes\n"), edit("list.txt", "one\nours\nthree\n"), moveMain(c, "list.txt", "one\\ntheirs\\nthree\\n")),
              reply(sh("git rev-parse -q --verify MERGE_HEAD; echo head=$?; git status --short; cat list.txt"), edit("list.txt", "one\nboth\nthree\n")),
            ],
          },
        },
      }),
    );
    const r = werk(c, "build", "app/1");
    expect(r.code).toBe(0);
    const passes = boardEvents(c).filter((e) => e.type === "pass_recorded");
    expect(passes[0]).toMatchObject({ pass: 1, result: "red" });
    const msgs = launches(c).filter((l) => l.type === "message");
    expect(msgs).toHaveLength(2);
    expect(msgs[1].text).toContain("CONFLICT: list.txt");
    expect(msgs[1].text).toContain("Conflicted files");
    expect(msgs[1].text).toMatch(/- list\.txt/);
    // the merge was open in the worktree when pass 2 started
    const seen = launches(c).find((l) => l.type === "run" && l.launch === 2);
    expect(seen.out).toContain("head=0");
    expect(seen.out).toContain("<<<<<<<");
    // no check ran on pass 1: only pass 2's check ran
    expect(checkRuns(c)).toHaveLength(1);
  });

  test("13.4 a second build continues the earlier branch when it sits on the tip", async () => {
    const c = await setup({ makefile: (w) => logMake(w, ["ok.txt"]) });
    writeFileSync(
      c.script,
      JSON.stringify({
        roles: {
          builder: {
            replies: [
              reply(edit("keep1.txt", "k1\n")),
              reply(edit("keep2.txt", "k2\n")),
              reply(sh("ls; pwd -P; git log --format=%s"), edit("ok.txt", "yes\n")),
            ],
          },
        },
      }),
    );
    expect(werk(c, "build", "app/1", "--cap", "2").code).toBe(1);
    expect(git(c.target, "rev-list", "--count", "main..werk-ticket/app/1").trim()).toBe("2");
    const before = git(c.target, "rev-parse", "werk-ticket/app/1").trim();
    expect(werk(c, "build", "app/1").code).toBe(0);
    const ran = launches(c).find((l) => l.type === "run");
    expect(ran.out).toContain("keep1.txt");
    expect(ran.out).toContain("keep2.txt");
    expect(ran.out).toContain("pass 1");
    expect(ran.out).toContain("pass 2");
    git(c.target, "merge-base", "--is-ancestor", before, "werk-ticket/app/1");
  });

  test("13.5 a second build starts from the tip when the earlier branch does not sit on it", async () => {
    const c = await setup({ makefile: (w) => logMake(w, ["ok.txt"]) });
    writeFileSync(
      c.script,
      JSON.stringify({
        roles: {
          builder: {
            replies: [
              reply(edit("keep1.txt", "k1\n")),
              reply(edit("keep2.txt", "k2\n")),
              reply(sh("ls; git log --format=%s"), edit("ok.txt", "yes\n")),
            ],
          },
        },
      }),
    );
    expect(werk(c, "build", "app/1", "--cap", "2").code).toBe(1);
    const old = git(c.target, "rev-parse", "werk-ticket/app/1").trim();
    commitInTarget(c, { "newmain.txt": "n\n" });
    expect(werk(c, "build", "app/1").code).toBe(0);
    const ran = launches(c).find((l) => l.type === "run");
    expect(ran.out).toContain("newmain.txt");
    expect(ran.out).not.toContain("keep1.txt");
    expect(ran.out).not.toContain("keep2.txt");
    expect(ran.out).not.toContain("pass 1");
    expect(Bun.spawnSync(["git", "merge-base", "--is-ancestor", old, "werk-ticket/app/1"], { cwd: c.target }).exitCode).toBe(1);
  });
});
