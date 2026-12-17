// v0/25 steps: the merge loop of `werk run`, on a copy of the base project, with a scripted builder and a real target repository.
// Usage: bun m25.ts <scenario>   (WERK_BASE is the base project; WERK_ROOT is the checkout)
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

const root = process.env.WERK_ROOT as string;
const base = process.env.WERK_BASE as string;
if (!root || !base) throw new Error("WERK_ROOT and WERK_BASE must be set");
const cli = `${root}/core/program/src/cli.ts`;
const scenario = process.argv[2] as string;

const work = realpathSync(mkdtempSync(join(tmpdir(), "m25-")));
const proj = join(work, "proj");
cpSync(base, proj, { recursive: true });
const scriptPath = join(work, "script.json");

const env: Record<string, string> = {
  ...(process.env as Record<string, string>),
  BUN_OPTIONS: `--tsconfig-override=${root}/.werk-heldout/m25_tsconfig.json`,
  PATH: [`${root}/testing/fake-agent/bin`, ...(process.env.PATH ?? "").split(delimiter)].join(delimiter),
  WERK_FAKE_SCRIPT: scriptPath,
};
delete env.WERK_SESSION;

type Step = Record<string, unknown>;
const result = (usd = 0.25): Step => ({ event: { type: "result", subtype: "success", is_error: false, total_cost_usd: usd, duration_ms: 10 } });
const edit = (path: string, content: string): Step => ({ edit: { path, content } });
const reply = (files: Record<string, string>, usd = 0.25): Step[] => [...Object.entries(files).map(([p, c]) => edit(p, c)), result(usd)];
const play = (replies: Step[][]) => writeFileSync(scriptPath, JSON.stringify({ roles: { builder: { replies } } }));

const git = (cwd: string, ...args: string[]) =>
  Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, stdout: "pipe", stderr: "pipe" }).stdout.toString().trim();

async function werk(args: string[], extra: Record<string, string> = {}) {
  const p = Bun.spawn([process.execPath, cli, ...args], { cwd: proj, env: { ...env, ...extra }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { out, err: err.replace(/^Internal error: directory mismatch.*\n/gm, ""), code };
}
async function ok(args: string[]) {
  const r = await werk(args);
  if (r.code !== 0) throw new Error(`FAIL: werk ${args.join(" ")} exit ${r.code}: ${r.err}${r.out}`);
  return r.out;
}
function check(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`FAIL: ${msg}`);
}
async function until<T>(read: () => T | undefined | false | Promise<T | undefined | false>, what: string, ms = 30000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await read();
    if (v) return v;
    if (Date.now() > end) throw new Error(`FAIL: timed out waiting for ${what}`);
    await Bun.sleep(50);
  }
}

const ticketText = (title: string, blockedBy = "", checks = ["test"]) =>
  `title: ${title}\ncites: login\nblocked_by: ${blockedBy}\nstories: 1\ntouches: ${title.toLowerCase().replaceAll(" ", "-")}\n\n## What to build\n\nBuild ${title}.\n\n## Acceptance criteria\n\n- [ ] ${title} works.\n\n## Checks\n\n${checks.map((c) => `- \`make ${c}\``).join("\n")}\n`;

let server: ReturnType<typeof Bun.spawn> | undefined;
async function serve() {
  server = Bun.spawn([process.execPath, cli, "serve"], { cwd: proj, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const reader = (server.stdout as ReadableStream<Uint8Array>).getReader();
  const dec = new TextDecoder();
  let seen = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) throw new Error(`FAIL: werk serve ended before it served: ${seen}`);
    seen += dec.decode(value, { stream: true });
    if (/serving .* at http:\/\/\S+/.test(seen)) break;
  }
  // Keep draining so the server never blocks on a full pipe.
  void (async () => {
    for (;;) if ((await reader.read()).done) return;
  })();
  void new Response(server.stderr as ReadableStream).text();
}

/** A decided card `login` under the top card, a spec, tickets, a target repository with a main line, and the tickets placed. */
async function project(tickets: Record<string, string>, targets: Record<string, string>, replies: Step[][], opts: { place?: boolean } = {}) {
  play(replies);
  await serve();
  await ok(["add", "login", "--title", "Login", "--why", "People sign in.", "--parent", "what", "--who", "you", "--unchallenged", "no other way to sign in was weighed", "--actor", "you"]);
  await ok(["accept", "login", "--actor", "you"]);
  await ok(["kill", "login", "--form", "revisit", "--actor", "you"]);
  await ok(["status", "login", "decided", "--actor", "you"]);
  const plan = join(proj, ".werk", "plan", "login");
  mkdirSync(join(plan, "tickets"), { recursive: true });
  for (const [n, t] of Object.entries(tickets)) writeFileSync(join(plan, "tickets", n), t);
  writeFileSync(join(plan, "spec.md"), "## User stories\n\n1. As a person, I want it.\n");
  const dir = join(work, "target");
  mkdirSync(dir);
  git(dir, "init", "-q", "-b", "main");
  writeFileSync(join(dir, "Makefile"), Object.entries(targets).map(([n, r]) => `${n}:\n\t@${r}\n`).join("\n"));
  writeFileSync(join(dir, "README"), "target\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "start");
  await ok(["target", dir]);
  if (opts.place !== false) await ok(["ticket", "place", "login"]);
  return dir;
}

interface Ev {
  type: string;
  [k: string]: unknown;
}
const boardEvents = (): Ev[] => {
  const f = join(proj, ".werk", "board.jsonl");
  return existsSync(f) ? readFileSync(f, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l) as Ev) : [];
};
/** The columns a ticket went through, in order, from the moves of the board log. */
const path = (ticket: string): string[] => {
  const cols: string[] = [];
  for (const e of boardEvents()) {
    if (e.type === "board:planned" && e.id === ticket) cols.push((e.blockedBy as string[]).length > 0 ? "blocked" : "ready");
    if (e.type === "board:moved" && e.id === ticket) cols.push(e.to as string);
  }
  return cols;
};
const listing = async () => (await ok(["ticket", "list"]));

let failure: unknown;
try {
  if (scenario === "25.1") {
    const target = await project(
      { "01-first.md": ticketText("First"), "02-second.md": ticketText("Second", "1") },
      { test: "true" },
      [reply({ "first.txt": "1\n" }), reply({ "second.txt": "2\n" }, 0.5)],
    );
    const start = await werk(["run", "login"]);
    check(start.code === 0, `werk run login: exit ${start.code}: ${start.err}${start.out}`);
    const gate = await until(async () => {
      const g = await werk(["gate", "login"]);
      return /is open/.test(g.out) ? g.out : undefined;
    }, "G2 to open on the run digest", 60000);
    const events = boardEvents();
    const p1 = path("login/01");
    const p2 = path("login/02");
    check(JSON.stringify(p1) === JSON.stringify(["ready", "building", "merging", "done"]), `first ticket path: ${p1}`);
    check(JSON.stringify(p2) === JSON.stringify(["blocked", "ready", "building", "merging", "done"]), `second ticket path: ${p2}`);
    const idx = (t: string, to: string) => events.findIndex((e) => e.type === "board:moved" && e.id === t && e.to === to);
    check(idx("login/01", "done") >= 0 && idx("login/02", "ready") > idx("login/01", "done"), "the second ticket is ready only after the first is done");
    check(idx("login/02", "building") > idx("login/02", "ready"), "the second builds after it is ready");
    const subjects = git(target, "log", "--first-parent", "--format=%s", "main").split("\n");
    const a = subjects.findIndex((s) => s.includes("login/01"));
    const b = subjects.findIndex((s) => s.includes("login/02"));
    check(a >= 0 && b >= 0 && b < a, `main line holds the first work before the second: ${subjects}`);
    check(existsSync(join(target, "first.txt")) && existsSync(join(target, "second.txt")), "both files are on the main line");
    check(/## Merged tickets/.test(gate) || (await werk(["gate", "login"])).out.includes("Merged tickets"), `digest: ${gate}`);
    const g = (await werk(["gate", "login"])).out;
    check(/login\/01 First: 1 pass, \$0\.25/.test(g), `digest lists the first ticket with passes and cost: ${g}`);
    check(/login\/02 Second: 1 pass, \$0\.50/.test(g), `digest lists the second ticket with passes and cost: ${g}`);
    const board = await listing();
    check(/done \(2\)/.test(board), `board: ${board}`);
    // The run ended by itself: no worker is left.
    const again = await werk(["run", "login", "--stop"]);
    check(again.code !== 0, `a stop of an ended run is refused: ${again.out}`);
  } else if (scenario === "25.2") {
    const target = await project(
      { "01-one.md": ticketText("One") },
      { test: 'test -f good.txt || { echo "good.txt is missing"; exit 1; }' },
      [reply({ "bad.txt": "x\n" }), reply({ "good.txt": "y\n" })],
    );
    const start = await werk(["run", "login"]);
    check(start.code === 0, `werk run login: ${start.err}${start.out}`);
    const gate = await until(async () => {
      const g = await werk(["gate", "login"]);
      return /is open/.test(g.out) ? g.out : undefined;
    }, "G2 to open", 60000);
    const events = boardEvents();
    const ends = events.filter((e) => e.type === "board:pass-ended");
    check(ends.length === 2, `two passes ended: ${JSON.stringify(ends)}`);
    check(ends[0]?.result === "red", `pass 1 is red: ${JSON.stringify(ends[0])}`);
    check(ends[1]?.result === "green", `pass 2 is green: ${JSON.stringify(ends[1])}`);
    // The prompt of pass 2 holds the failed check and the end of its output.
    const rec = join(work, "script.json");
    const records = readRecords(rec);
    const prompts = records.filter((r) => r.kind === "message" && r.role === "builder");
    check(prompts.length === 2, `two builder prompts: ${prompts.length}`);
    const p2 = String(prompts[1]?.text ?? "");
    check(p2.includes("make test") && p2.includes("good.txt is missing"), `prompt of pass 2: ${p2}`);
    const cols = path("login/01");
    check(JSON.stringify(cols.slice(-3)) === JSON.stringify(["building", "merging", "done"]), `ticket path: ${cols}`);
    check(/login\/01 One: 2 passes/.test((await werk(["gate", "login"])).out), `digest: ${gate}`);
    check(existsSync(join(target, "good.txt")), "the good file is on the main line");
  } else if (scenario === "25.3") {
    await project({ "01-one.md": ticketText("One") }, { test: "true" }, [[{ wait: 60000 }, result()], reply({ "one.txt": "1\n" })]);
    const start = await werk(["run", "login"]);
    check(start.code === 0, `werk run login: ${start.err}${start.out}`);
    const view = async () => JSON.parse((await ok(["ticket", "list", "--json"]).catch(() => "null")) || "null");
    void view;
    await until(async () => /building \(1\)\n\s+login\/01\s+One\s+\[running\]/.test(await listing()), "the ticket to build with a running session");
    const stop = await werk(["run", "login", "--stop"]);
    check(stop.code === 0, `stop: ${stop.err}${stop.out}`);
    const after = await listing();
    check(/ready \(1\)\n\s+login\/01/.test(after), `ticket back in ready: ${after}`);
    check(!/\[running\]/.test(after), `no pulse: ${after}`);
    check(!/building \(\d+\)/.test(after) || /building \(0\)/.test(after), `building column is empty: ${after}`);
    if (process.env.M25_DEBUG) console.log(after);
    const moved = boardEvents().filter((e) => e.type === "board:moved" && e.id === "login/01").at(-1);
    check(moved?.to === "ready" && /stop/.test(String(moved?.reason ?? "")), `move back with the stop reason: ${JSON.stringify(moved)}`);
    // A new run builds that ticket first.
    const again = await werk(["run", "login"]);
    check(again.code === 0, `new run: ${again.err}${again.out}`);
    await until(async () => (await werk(["gate", "login"])).out.includes("is open"), "the new run to end", 60000);
    check(path("login/01").at(-1) === "done", `ticket done: ${path("login/01")}`);
  } else if (scenario === "25.4") {
    await project({ "01-one.md": ticketText("One") }, { test: "true" }, [reply({ "one.txt": "1\n" })]);
    const before = boardEvents().length;
    const listed = await listing();
    const r = await werk(["run", "login/extra"]);
    check(r.code !== 0, `exit code is not 0: ${r.code}`);
    check(/login\/extra/.test(r.err) && /not found|no card|does not exist|no subtree/i.test(r.err), `error names the missing subtree: ${r.err}`);
    check(boardEvents().length === before, "no event reached the board log");
    check((await listing()) === listed, "the board did not change");
    const runs = boardEvents().filter((e) => e.type === "board:run-started");
    check(runs.length === 0, "no run started");
  } else if (scenario === "25.5") {
    await project({ "01-one.md": ticketText("One") }, { test: "true" }, [reply({ "one.txt": "1\n" })]);
    await werk(["run", "login"]);
    await until(async () => (await werk(["gate", "login"])).out.includes("is open"), "G2 to open", 60000);
    const refused = await werk(["gate", "login", "approve", "--actor", "agent"]);
    check(refused.code !== 0, `the agent's approval is refused: exit ${refused.code}`);
    check(/actor/.test(refused.err), `the refusal names the actor: ${refused.err}`);
    check(/is open/.test((await werk(["gate", "login"])).out), "G2 stays open");
    const approved = await werk(["gate", "login", "approve", "--actor", "you"]);
    check(approved.code === 0, `the person's approval succeeds: ${approved.err}${approved.out}`);
    check(/approved/.test((await werk(["gate", "login"])).out), "G2 shows as approved");
  } else throw new Error(`unknown scenario ${scenario}`);
  console.log(`ok ${scenario}`);
} catch (e) {
  failure = e;
  if (process.env.M25_DEBUG) for (const ev of boardEvents()) console.log(JSON.stringify(ev));
} finally {
  server?.kill();
  // Stop the core that the server started, and any worker left behind.
  try {
    const lock = JSON.parse(readFileSync(join(proj, ".werk", "core.json"), "utf8")) as { pid?: number };
    if (lock.pid) process.kill(lock.pid, "SIGTERM");
  } catch {}
  rmSync(work, { recursive: true, force: true });
}
if (failure) {
  console.log(String((failure as Error).stack ?? failure));
  process.exit(1);
}
process.exit(0);

function readRecords(path: string): { kind: string; role?: string; text?: string }[] {
  const rec = `${path}.launches.jsonl`;
  return existsSync(rec)
    ? readFileSync(rec, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l))
    : [];
}
