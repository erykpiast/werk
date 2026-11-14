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

const gres = { type: "result", total_cost_usd: 0.1, usage: { input_tokens: 1, output_tokens: 1 } };
const PASS_GRADE = [{ event: { ...gres, result: JSON.stringify({ verdicts: [{ line: "c1", score: 4, gap: "" }, { line: "scope", score: 5, gap: "" }] }) } }];
const CLEAN = [{ event: { ...gres, result: JSON.stringify({ findings: [] }) } }];
const rolesOf = (builder: object[][]) => ({
  builder: { replies: builder },
  grader: { replies: Array.from({ length: 12 }, () => PASS_GRADE) },
  reviewer: { replies: Array.from({ length: 12 }, () => CLEAN) },
});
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
  writeFileSync(script, JSON.stringify({ roles: rolesOf(opts.replies ?? []) }));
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


const decide = (c: Ctx, id: string, title: string) => {
  for (const args of [
    ["add", id, "--title", title, "--why", "A reason."],
    ["who", id, "me"],
    ["kill", id, "--form", "revisit"],
    ["status", id, "decided"],
    ["accept", id, "--actor", "you"],
  ]) {
    const r = werk(c, ...args);
    if (r.code !== 0) throw new Error(`${args.join(" ")}: ${r.err}${r.out}`);
  }
};
const withCards = async (opts: Parameters<typeof setup>[0] = {}) => {
  const c = await setup(opts);
  decide(c, "build-card-obligation", "A build owes the map one card obligation");
  decide(c, "build-decision-scope", "A decision is a choice others see");
  decide(c, "build-agent-decisions", "A builder records its decisions");
  return c;
};
const MAIN = join(root, "server", "cli", "main.ts");
const w = (c: Ctx) => `cd '${c.dir}' && ${process.execPath} ${MAIN}`;
const obligations = (c: Ctx) => foldLog(readFileSync(join(c.map, "log.jsonl"), "utf8")).map.obligations ?? {};
const decisionEvents = (c: Ctx) => boardEvents(c).filter((e) => e.type === "decision_recorded");
const FULL = (card = "build-agent-decisions") =>
  `--question "Which cap?" --option "Cap at 5 — a bound" --option "No cap — never ends" --chosen "Cap at 5" --rule "Cap at 5." --why "It ends." --review "A ticket needs more." --card ${card} --card build-decision-scope --basis "build-decision-scope — it sets what a decision is"`;

const setReplies = (c: Ctx, replies: object[][]) =>
  writeFileSync(c.script, JSON.stringify({ roles: rolesOf(replies) }));

describe("14", () => {
  test("14.1 the brief lists decided cards, the run's earlier decision and the search rule", async () => {
    const c = await withCards({ replies: [reply(edit("ok.txt", "yes\n"))] });
    const { openBoard } = await import("../server/board/store");
    (await openBoard(c.map)).write([
      { type: "decision_recorded", id: "app/1", question: "Q?", options: [{ label: "A" }, { label: "B", why: "w" }], chosen: 0, rule: "Earlier rule zeta.", why: "Because.", review: "R.", refines: "build-agent-decisions", basis: [] },
    ]);
    expect(werk(c, "build", "app/1").code).toBe(0);
    const msg = launches(c).find((l) => l.type === "message");
    expect(msg.text).toContain("build-card-obligation");
    expect(msg.text).toContain("A build owes the map one card obligation");
    expect(msg.text).toContain("build-decision-scope");
    expect(msg.text).toContain("A decision is a choice others see");
    expect(msg.text).toContain("Earlier rule zeta.");
    expect(msg.text).toMatch(/as if it were a decided card|as if decided/);
    expect(msg.text).toMatch(/werk search/);
    expect(msg.text).toMatch(/search the map/i);
  });

  test("14.2 a decide call records one decision, closes the obligation, and the next brief shows it", async () => {
    const c = await withCards();
    setReplies(c, [
      reply(sh(`${w(c)} decide app/1 ${FULL()}; echo code=$?`)),
      reply(edit("ok.txt", "yes\n")),
    ]);
    expect(werk(c, "build", "app/1").code).toBe(0);
    const ran = launches(c).find((l) => l.type === "run" && l.launch === 1);
    expect(ran.out).toContain("code=0");
    expect(decisionEvents(c)).toHaveLength(1);
    const ob = Object.values(obligations(c));
    expect(ob).toHaveLength(1);
    expect(ob[0].closed).toMatchObject({ how: "decided" });
    const msgs = launches(c).filter((l) => l.type === "message");
    expect(msgs.length).toBeGreaterThan(1);
    expect(msgs[1].text).toContain("Cap at 5.");
  });

  test("14.3 an incomplete decide exits 2 and a decide with an unknown card exits 1; nothing is recorded", async () => {
    const c = await withCards();
    const noReview = `--question "Q?" --option "A — a" --option "B — b" --chosen "A" --rule "R." --why "W." --card build-agent-decisions`;
    setReplies(c, [
      reply(
        sh(`${w(c)} decide app/1 ${noReview} 2>&1; echo code=$?`),
        sh(`${w(c)} decide app/1 ${FULL("no-such-card")} 2>&1; echo code=$?`),
      ),
    ]);
    expect(werk(c, "build", "app/1", "--cap", "1").code).toBe(1);
    const outs = launches(c).filter((l) => l.type === "run").map((l) => l.out as string);
    const all = outs.join("\n");
    expect(all).toContain("code=2");
    expect(all).toMatch(/usage|werk decide/i);
    expect(all).toContain("code=1");
    expect(all).toContain("no-such-card");
    expect(decisionEvents(c)).toHaveLength(0);
    const ob = Object.values(obligations(c));
    expect(ob).toHaveLength(1);
    expect(ob[0].closed).toBeUndefined();
  });

  test("14.4 followed closes the obligation; a second build opens a new open one", async () => {
    const c = await withCards();
    setReplies(c, [
      reply(sh(`${w(c)} followed build-$WERK_BUILD --cards "#build-card-obligation,build-decision-scope"; echo code=$?`)),
      reply(),
    ]);
    expect(werk(c, "build", "app/1", "--cap", "1").code).toBe(1);
    const out1 = launches(c).find((l) => l.type === "run").out as string;
    expect(out1).toContain("code=0");
    const first = obligations(c);
    const [id1] = Object.keys(first) as [string];
    expect(first[id1]?.closed).toMatchObject({ how: "followed", cards: ["build-card-obligation", "build-decision-scope"] });
    const snapshot = JSON.stringify(first[id1]);
    expect(werk(c, "build", "app/1", "--cap", "1").code).toBe(1);
    const second = obligations(c);
    expect(Object.keys(second)).toHaveLength(2);
    const id2 = Object.keys(second).find((k) => k !== id1) as string;
    expect(second[id2]?.closed).toBeUndefined();
    expect(JSON.stringify(second[id1])).toBe(snapshot);
  });
});
