// v0/38 steps: a real core on a copy of the base project, this checkout's own command line, a scripted fake agent.
// The target repository is made here, with a Makefile for the checks. A shell script that each fake builder runs
// decides what that builder does from its session tag, so the test does not depend on which launch gets which ticket.
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BoardView } from "@werk/board";
import { call } from "../core/program/src/wire-client.ts";

const root = process.env.WERK_ROOT as string;
const work = process.env.WERK_WORK as string;
const scenario = process.argv[2] as string;
const CLI = `${root}/core/program/src/cli.ts`;
const SUBTREE = "build-parallel";
const CITES = ["build-parallel", "build-tip-in"];
const scratch = mkdtempSync(join(tmpdir(), "t38-"));
const scriptPath = join(scratch, "script.json");
const behaviorPath = join(scratch, "behavior.sh");
const log = join(scratch, "notes.log");

function check(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`FAIL: ${msg}`);
}

const env: Record<string, string> = {};
for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;
Object.assign(env, {
  WERK_FAKE_SCRIPT: scriptPath,
  WERK_TREE_PORT_FIRST: process.env.WERK_PORT_FIRST ?? "41000",
  WERK_TREE_PORT_LAST: process.env.WERK_PORT_LAST ?? "41099",
  WERK_TREE_PORT_SIZE: "10",
  WERK_TREE_PORTS_DIR: join(scratch, "ports"),
  WERK_T38_LOG: log,
});

function werk(...args: string[]) {
  const r = Bun.spawnSync([process.execPath, CLI, ...args], { cwd: work, env, stdin: "ignore" });
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
}
function ok(...args: string[]): string {
  const r = werk(...args);
  if (r.code !== 0) throw new Error(`FAIL: werk ${args.join(" ")} exit ${r.code}: ${r.out}${r.err}`);
  return r.out;
}

// ---- the target repository

function git(cwd: string, ...args: string[]): string {
  const r = Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  return r.stdout.toString().trim();
}
const target = join(scratch, "target");
function makeTarget(recipe: string, files: Record<string, string> = {}): void {
  mkdirSync(target);
  git(target, "init", "-q", "-b", "main");
  writeFileSync(join(target, "Makefile"), `test:\n${recipe}\n`);
  writeFileSync(join(target, "README"), "target\n");
  for (const [name, text] of Object.entries(files)) writeFileSync(join(target, name), text);
  git(target, "add", "-A");
  git(target, "commit", "-q", "-m", "start");
}
const recipe = (...lines: string[]) => lines.map((l) => `\t@${l}`).join("\n");

// ---- the map, the tickets, the script

function addDecided(id: string, parent: string): void {
  ok("add", id, "--title", `Card ${id} is settled`, "--why", `Why of ${id}.`, "--parent", parent, "--who", "me");
  ok("accept", id, "--actor", "you");
  ok("kill", id, "--form", "revisit", "--text", "revisit at any time");
  ok("status", id, "decided");
}
const ticketText = (title: string, touches: string, blockedBy = "") =>
  `title: ${title}\ncites: ${CITES.join(", ")}\nblocked_by: ${blockedBy}\nstories: 1\ntouches: ${touches}\n\n## What to build\n\nBuild ${title}.\n\n## Acceptance criteria\n\n- [ ] ${title} works.\n\n## Checks\n\n- \`make test\`\n`;

const result = { event: { type: "result", subtype: "success", is_error: false, total_cost_usd: 0.25, duration_ms: 10 } };
const say = (text: string) => ({ event: { type: "assistant", message: { id: "m1", content: [{ type: "text", text }] } } });
const verdicts = ["criterion-1", ...CITES.map((c) => `card:${c}`), "scope"]
  .map((item) => JSON.stringify({ item, score: 5, gap: "" }))
  .join("\n");
const quiet = Array.from({ length: 40 }, () => [say("Nothing to report."), result]);
function writeScript(builder: unknown[][]): void {
  writeFileSync(
    scriptPath,
    JSON.stringify({
      roles: {
        builder: { replies: builder },
        grader: { replies: Array.from({ length: 40 }, () => [say(verdicts), result]) },
        reviewer: { replies: quiet },
        "visual-judge": { replies: quiet },
      },
    }),
  );
}
/** Every builder launch runs the same shell script, which tells the tickets apart by the session tag. */
function shellBuilders(body: string): void {
  writeFileSync(
    behaviorPath,
    `#!/bin/sh\nn=$(echo "$WERK_SESSION" | sed -E 's/.*-([0-9]+)\\.b[0-9]+\\.p[0-9]+$/\\1/')\np=$(echo "$WERK_SESSION" | sed -E 's/.*\\.p([0-9]+)$/\\1/')\n${body}\n`,
  );
  writeScript(Array.from({ length: 40 }, () => [{ run: `sh ${behaviorPath}` }, result]));
}

type Server = { url: string; stop: () => Promise<void> };
async function startServer(): Promise<Server> {
  const proc = Bun.spawn([process.execPath, CLI, "serve"], { cwd: work, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const reader = proc.stdout.getReader();
  const decoder = new TextDecoder();
  let seen = "";
  let url = "";
  while (!url) {
    const { value, done } = await reader.read();
    if (done) throw new Error(`FAIL: werk serve ended: ${seen}${await new Response(proc.stderr).text()}`);
    seen += decoder.decode(value, { stream: true });
    url = /serving .* at (http:\/\/\S+)/.exec(seen)?.[1] ?? "";
  }
  return {
    url,
    stop: async () => {
      proc.kill("SIGTERM");
      await Promise.race([proc.exited, Bun.sleep(5000)]);
    },
  };
}

let server: Server | undefined;
const board = (): Promise<BoardView> => call(server!.url, "board.list", {});
async function until<T>(read: () => Promise<T | undefined | false> | T | undefined | false, what: string, ms = 60000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await read();
    if (v) return v;
    if (Date.now() > end) throw new Error(`FAIL: timed out waiting for ${what}`);
    await Bun.sleep(20);
  }
}
const col = (b: BoardView, id: string) => b.tickets.find((t) => t.id === id)?.column;
const tid = (n: number) => `${SUBTREE}/${String(n).padStart(2, "0")}`;
const ended = (b: BoardView) => (b.runs[0]?.endedAt ? b : undefined);

async function setup(tickets: Record<string, string>): Promise<void> {
  server = await startServer();
  addDecided("build-parallel", "what");
  addDecided("build-tip-in", "build-parallel");
  const folder = join(work, ".werk", "plan", SUBTREE, "tickets");
  mkdirSync(folder, { recursive: true });
  for (const [name, text] of Object.entries(tickets)) writeFileSync(join(folder, name), text);
  writeFileSync(join(work, ".werk", "plan", SUBTREE, "spec.md"), "## User stories\n\n1. As a person, I want it.\n");
  ok("target", target);
  const placed = ok("ticket", "place", SUBTREE);
  check(!/fail/i.test(placed), `place: ${placed}`);
}
const subjects = () => git(target, "log", "--first-parent", "--format=%s", "main").split("\n");
const mainText = (file: string) => git(target, "show", `main:${file}`);

async function finish(failure: unknown): Promise<never> {
  try {
    const b = await board();
    for (const r of b.runs) if (r.pid) try { process.kill(r.pid, "SIGTERM"); } catch {}
  } catch {}
  await server?.stop();
  if (failure || process.env.T38_DEBUG) {
    try {
      for (const l of readFileSync(join(work, ".werk", "board.jsonl"), "utf8").split("\n").filter(Boolean)) {
        const e = JSON.parse(l);
        if (e.type === "board:moved" || e.type === "board:pass-ended") console.log(`${e.at.slice(11, 23)} ${e.type} ${e.id} ${e.to ?? ""} ${e.reason ?? ""} ${e.result ?? ""}`.slice(0, 300));
      }
    } catch {}
  }
  if (failure) {
    console.log(String((failure as Error).stack ?? failure));
    process.exit(1);
  }
  console.log("ok");
  process.exit(0);
}

type Rec = Record<string, any>;
function records(): Rec[] {
  const p = `${scriptPath}.launches.jsonl`;
  return existsSync(p) ? readFileSync(p, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
}
/** The prompt that the builder of one session got. */
function promptOf(session: RegExp): string | undefined {
  const recs = records();
  const launch = recs.find((r) => r.kind === "launch" && r.role === "builder" && session.test(r.env?.WERK_SESSION ?? ""));
  return recs.find((r) => r.kind === "message" && r.role === "builder" && r.launch === launch?.launch)?.text;
}

let failure: unknown;
try {
  if (scenario === "38.1") {
    makeTarget(recipe("true"));
    shellBuilders(
      [
        'echo "$n" > "f$n.txt"',
        'case "$n" in 01) sleep 2;; 02|03) sleep 7;; *) sleep 0.2;; esac',
      ].join("\n"),
    );
    await setup({
      "01-one.md": ticketText("Ticket one", "map view"),
      "02-two.md": ticketText("Ticket two", "decision log"),
      "03-three.md": ticketText("Ticket three", "chat pane"),
      "04-four.md": ticketText("Ticket four", " Map View , board log"),
    });
    const before = await board();
    check([1, 2, 3, 4].every((n) => col(before, tid(n)) === "ready"), `before the run: ${before.tickets.map((t) => `${t.id}=${t.column}`)}`);
    ok("run", SUBTREE);
    const seen: Record<string, string>[] = [];
    let together = false;
    let fourStarted = false;
    let lastPulse = "";
    const end = Date.now() + 300000;
    for (;;) {
      const b = await board();
      const now = Object.fromEntries(b.tickets.map((t) => [t.id, t.column]));
      if (JSON.stringify(now) !== JSON.stringify(seen.at(-1)) || b.pulsing.join() !== lastPulse) {
        lastPulse = b.pulsing.join();
        seen.push(now);
        if (process.env.T38_DEBUG) console.log(`${Date.now() % 1e6} ${JSON.stringify(now)} pulsing=${b.pulsing}`);
      }
      if (now[tid(1)] === "building" && now[tid(2)] === "building" && now[tid(3)] === "building") {
        if (!together) check(now[tid(4)] === "ready", `ticket 4 is ${now[tid(4)]} while 1, 2 and 3 build`);
        together = true;
      }
      if (now[tid(4)] !== "ready" && now[tid(4)] !== "blocked") {
        if (!fourStarted) check(now[tid(1)] === "done", `ticket 4 left ready while ticket 1 was ${now[tid(1)]}`);
        fourStarted = true;
      }
      if (ended(b)) break;
      if (Date.now() > end) throw new Error(`FAIL: the run did not end: ${JSON.stringify(b.tickets.map((t) => [t.id, t.column, t.reason]))}`);
      await Bun.sleep(25);
    }
    check(together, "tickets 1, 2 and 3 were never in the building column together");
    check(fourStarted, "ticket 4 never left the ready column");
    const last = await board();
    check(last.tickets.every((t) => t.column === "done"), `end: ${last.tickets.map((t) => `${t.id}=${t.column}`)}`);
    check(last.tickets.length === 4, `tickets: ${last.tickets.length}`);
  } else if (scenario === "38.2") {
    makeTarget(recipe("true"), { "list.txt": "a\nb\n" });
    shellBuilders(['case "$n" in 01) sleep 0.3; echo one >> list.txt;; *) sleep 3; echo two >> list.txt;; esac'].join("\n"));
    await setup({
      "01-one.md": ticketText("Ticket one", "map view"),
      "02-two.md": ticketText("Ticket two", "decision log"),
    });
    ok("run", SUBTREE);
    const done = await until(async () => ended(await board()), "the run to end");
    check(done.tickets.map((t) => t.column).join() === "done,done", `columns: ${done.tickets.map((t) => t.column)}`);
    check(done.tickets.every((t) => t.passes === 1 && t.builds === 1), `passes: ${done.tickets.map((t) => `${t.id} ${t.passes}/${t.builds}`)}`);
    const pipe = await call(server!.url, "pipeline.read", {});
    const passes = pipe.steps.filter((s: Rec) => s.kind === "pass");
    check(passes.length === 2 && passes.every((s: Rec) => s.result === "green"), `passes: ${JSON.stringify(passes.map((s: Rec) => [s.id, s.result]))}`);
    const list = mainText("list.txt").split("\n");
    check(JSON.stringify(list) === JSON.stringify(["a", "b", "one", "two"]), `list: ${JSON.stringify(list)}`);
    check(subjects().slice(0, 2).join() === "werk: merge build-parallel/02,werk: merge build-parallel/01", `subjects: ${subjects()}`);
  } else if (scenario === "38.3") {
    // 01 changes the line first and merges. 02 changes it too and gets the conflict in its pass. 03 holds the merge queue with a slow check,
    // 04 waits in the queue behind it. The ticket with the conflict comes back after 04 joined the queue.
    makeTarget(
      recipe(
        'case "$$(pwd)" in *werk-merge-*) if [ -f slow.txt ] && ! git cat-file -e HEAD^1:slow.txt 2>/dev/null; then sleep 6; fi;; esac',
      ),
      { "shared.txt": "l1\nbase\nl3\n" },
    );
    shellBuilders(
      [
        'note() { echo "$(date +%s.%N 2>/dev/null || date +%s) $*" >> "$WERK_T38_LOG"; }',
        'case "$n" in',
        '  01) sleep 0.3; printf "l1\\nfirst\\nl3\\n" > shared.txt;;',
        '  02) if [ "$p" = 1 ]; then sleep 3; printf "l1\\nsecond\\nl3\\n" > shared.txt',
        '      else note "02 p$p branch=$(git branch --show-current) merge=$(git rev-parse -q --verify MERGE_HEAD >/dev/null && echo open || echo none) status=$(git status --porcelain | tr "\\n" "|")"; printf "l1\\nresolved\\nl3\\n" > shared.txt; fi;;',
        '  03) sleep 1.5; echo slow > slow.txt;;',
        '  04) sleep 4; echo four > four.txt;;',
        'esac',
      ].join("\n"),
    );
    await setup({
      "01-one.md": ticketText("Ticket one", "map view"),
      "02-two.md": ticketText("Ticket two", "decision log"),
      "03-three.md": ticketText("Ticket three", "chat pane"),
      "04-four.md": ticketText("Ticket four", "board log"),
    });
    ok("run", SUBTREE);
    // The pass of ticket 2 fails, and the next pass comes.
    const done = await until(async () => ended(await board()), "the run to end", 120000);
    const t2 = done.tickets.find((t) => t.id === tid(2));
    check(t2?.column === "done", `ticket 2: ${t2?.column}`);
    check((t2?.passes ?? 0) === 2, `ticket 2 passes: ${t2?.passes}`);
    const pipe = await call(server!.url, "pipeline.read", {});
    const p2 = pipe.steps.filter((s: Rec) => s.kind === "pass" && /-02\./.test(s.id)).map((s: Rec) => [s.id, s.result]);
    check(p2.length === 2 && p2[0][1] === "red" && p2[1][1] === "green", `passes of ticket 2: ${JSON.stringify(p2)}`);
    const conflict = JSON.stringify(pipe.steps.filter((s: Rec) => /-02\.b1\.p1/.test(s.id)));
    check(/conflict/i.test(conflict) || /conflict/i.test(readFileSync(log, "utf8")), `the failed pass shows no conflict: ${conflict.slice(0, 400)}`);
    const note = existsSync(log) ? readFileSync(log, "utf8") : "";
    check(/02 p2 branch=werk-build\/\S+ merge=open/.test(note), `the second pass did not start on the branch with the merge open: ${note}`);
    const prompt = promptOf(/-02\.b1\.p2$/) ?? "";
    check(/shared\.txt/.test(prompt) && /conflict/i.test(prompt), `prompt of pass 2: ${prompt.slice(0, 600)}`);
    check(/<<<<<<<|CONFLICT|Automatic merge failed/.test(prompt), `the prompt holds no conflict output: ${prompt.slice(0, 800)}`);
    const order = subjects().slice(0, 4).reverse().join();
    check(
      order === ["01", "03", "02", "04"].map((n) => `werk: merge ${SUBTREE}/${n}`).join(),
      `merge order on the main line: ${order}`,
    );
    check(mainText("shared.txt") === "l1\nresolved\nl3", `shared.txt: ${mainText("shared.txt")}`);
  } else if (scenario === "38.4") {
    // The check is red only in the merge tree, and only until the file FORBID is on the main line.
    const counter = join(scratch, "merge-runs");
    makeTarget(
      recipe(
        `case "$$(pwd)" in *werk-merge-*) echo "run $$(pwd)" >> ${counter}; [ -f FORBID ] || { echo "FORBID is missing"; exit 1; };; esac`,
      ),
    );
    shellBuilders(
      [
        'case "$n" in 01) echo one > one.txt;; *) echo ok > FORBID; sleep 5;; esac',
      ].join("\n"),
    );
    await setup({ "01-one.md": ticketText("Ticket one", "map view") });
    ok("run", SUBTREE);
    const second = await until(async () => {
      const b = await board();
      return b.tickets.find((t) => t.id === tid(2)) ? b : undefined;
    }, "the follow-up ticket");
    const f = second.tickets.find((t) => t.id === tid(2))!;
    check(f.blockedBy.length === 0, `blocked_by: ${f.blockedBy}`);
    check(f.column === "ready" || f.column === "building", `follow-up column: ${f.column}`);
    check(second.tickets.length === 2, `tickets: ${second.tickets.map((t) => t.id)}`);
    check(col(second, tid(1)) === "done", `merged ticket: ${col(second, tid(1))}`);
    check(JSON.stringify(Object.keys(f.cites).sort()) === JSON.stringify([...CITES].sort()), `cites: ${JSON.stringify(f.cites)}`);
    check(subjects()[0] === `werk: merge ${SUBTREE}/01`, `main: ${subjects()}`);
    const runs = existsSync(counter) ? readFileSync(counter, "utf8").split("\n").filter(Boolean).length : 0;
    check(runs === 1, `the check ran ${runs} times in a merge tree when the follow-up filed`);
    // The ticket file of the follow-up.
    const folder = join(work, ".werk", "plan", SUBTREE, "tickets");
    const files = readdirSync(folder).sort();
    check(files.length === 2 && files[1]?.startsWith("02-"), `ticket files: ${files}`);
    const text = readFileSync(join(folder, files[1] as string), "utf8");
    check(/^cites: build-parallel, build-tip-in$/m.test(text), `follow-up cites: ${text.split("\n").slice(0, 6).join(" / ")}`);
    check(text.includes("make test") && text.includes("FORBID is missing"), `follow-up text: ${text}`);
    check(/^## Checks\n\n- `make test`$/m.test(text), `follow-up checks: ${text}`);
    // The merge record: the board move and the pipeline step.
    const boardLog = readFileSync(join(work, ".werk", "board.jsonl"), "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l) as Rec);
    const moved = boardLog.find((e) => e.type === "board:moved" && e.id === tid(1) && e.to === "done");
    check(moved && /make test/.test(String(moved.reason)) && /red/.test(String(moved.reason)), `merge record: ${JSON.stringify(moved)}`);
    const planned = boardLog.find((e) => e.type === "board:planned" && e.id === tid(2));
    check(planned?.source === tid(1), `source of the new ticket: ${JSON.stringify(planned)}`);
    check(!boardLog.some((e) => e.type === "board:moved" && e.id === tid(2) && e.to === "blocked"), "the new ticket was blocked");
    const pipe = await call(server!.url, "pipeline.read", {});
    const redChecks = pipe.steps.filter((s: Rec) => s.kind === "check" && s.result === "red" && /\.m1\./.test(s.id));
    check(redChecks.length === 1, `red merge checks: ${JSON.stringify(redChecks.map((s: Rec) => s.id))}`);
    const done = await until(async () => ended(await board()), "the run to end", 90000);
    check(done.tickets.every((t) => t.column === "done"), `end: ${done.tickets.map((t) => `${t.id}=${t.column}`)}`);
    const mergeRuns = readFileSync(counter, "utf8").split("\n").filter(Boolean).length;
    check(mergeRuns === 2, `merge-tree check runs over the whole run: ${mergeRuns}`);
  } else if (scenario === "38.5") {
    makeTarget(recipe("true"));
    writeScript([
      [{ event: { type: "assistant", message: { id: "e1", content: [{ type: "text", text: "start" }] } } }, { edit: { path: "a.txt", content: "a\n" } }, { wait: 60000 }, result],
      [{ edit: { path: "b.txt", content: "b\n" } }, { wait: 5000 }, result],
    ]);
    await setup({
      "01-one.md": ticketText("Ticket one", "map view"),
      "02-two.md": ticketText("Ticket two", "decision log"),
    });
    ok("run", SUBTREE);
    await until(async () => (await board()).pulsing.length === 2, "both builds to run");
    // Ticket A is the one whose builder got the first launch.
    const launch1 = await until(() => records().find((r) => r.kind === "launch" && r.role === "builder" && r.launch === 1), "launch record");
    const tag = String(launch1.env?.WERK_SESSION);
    const num = Number(/-(\d+)\.b\d+\.p\d+$/.exec(tag)?.[1]);
    check(num === 1 || num === 2, `session tag: ${tag}`);
    const A = tid(num);
    const B = tid(num === 1 ? 2 : 1);
    const mid = await board();
    check(col(mid, A) === "building" && col(mid, B) === "building", `columns: ${mid.tickets.map((t) => `${t.id}=${t.column}`)}`);
    check(mid.pulsing.includes(A), "ticket A is not mid-pass");
    const archived = werk("ticket", "archive", A, "--reason", "not needed any more");
    check(archived.code === 0, `archive: ${archived.out}${archived.err}`);
    const t0 = Date.now();
    await until(async () => !(await board()).pulsing.includes(A), "the build of A to end", 8000);
    check(Date.now() - t0 < 8000, "the build took too long to end");
    const seenColumns = new Set<string>();
    const after = await until(async () => {
      const b = await board();
      seenColumns.add(String(col(b, A)));
      return ended(b);
    }, "the run to end", 90000);
    const a = after.tickets.find((t) => t.id === A)!;
    check(a.archived?.reason === "not needed any more", `archive of A: ${JSON.stringify(a.archived)}`);
    check(a.column !== "merging" && a.column !== "done", `column of A: ${a.column}`);
    check(!seenColumns.has("merging"), `A was seen in ${[...seenColumns]}`);
    const wordA = `${SUBTREE}-${String(num).padStart(2, "0")}`;
    check(!git(target, "log", "--format=%s", "main").includes(`${SUBTREE}/${String(num).padStart(2, "0")}`), "a commit of A is on the main line");
    check(!existsSync(join(target, "a.txt")), "a.txt of A is in the checkout of the main line");
    check(git(target, "branch", "--list", "--format=%(refname:short)").split("\n").some((b) => b.includes(wordA)), `branches: ${git(target, "branch", "--list")}`);
    check(col(after, B) === "done", `B: ${col(after, B)}`);
    check(subjects()[0] === `werk: merge ${B}`, `main: ${subjects()}`);
    check(existsSync(join(target, "b.txt")), "b.txt of B is not on the main line");
  } else throw new Error(`unknown scenario ${scenario}`);
} catch (e) {
  failure = e;
}
await finish(failure);
void appendFileSync;
