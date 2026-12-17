// v0/37 build steps: the pass classes, the base compare, the no-progress stop and the parked tickets of `werk run`,
// on a copy of the base project, with a scripted builder and a real target repository.
// Usage: bun x37.ts <scenario>   (WERK_BASE is the base project; WERK_ROOT is the checkout)
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { readRecords } from "@werk/fake-agent";

const root = process.env.WERK_ROOT as string;
const base = process.env.WERK_BASE as string;
if (!root || !base) throw new Error("WERK_ROOT and WERK_BASE must be set");
const cli = `${root}/core/program/src/cli.ts`;
const scenario = process.argv[2] as string;

const work = realpathSync(mkdtempSync(join(tmpdir(), "y37-")));
const proj = join(work, "proj");
cpSync(base, proj, { recursive: true });
const scriptPath = join(work, "script.json");

const env: Record<string, string> = {
  ...(process.env as Record<string, string>),
  BUN_OPTIONS: `--tsconfig-override=${root}/.werk-heldout/m25_tsconfig.json`,
  PATH: [`${root}/testing/fake-agent/bin`, ...(process.env.PATH ?? "").split(delimiter)].join(delimiter),
  WERK_FAKE_SCRIPT: scriptPath,
  WERK_TREE_PORT_FIRST: process.env.WERK_PORT_FIRST ?? "41000",
  WERK_TREE_PORT_LAST: process.env.WERK_PORT_LAST ?? "41099",
  WERK_TREE_PORT_SIZE: "10",
  WERK_TREE_PORTS_DIR: join(work, "ports"),
};
delete env.WERK_SESSION;

type Step = Record<string, unknown>;
const result = (usd = 0.25): Step => ({ event: { type: "result", subtype: "success", is_error: false, total_cost_usd: usd, duration_ms: 10 } });
const edit = (path: string, content: string): Step => ({ edit: { path, content } });
const say = (text: string): Step => ({ event: { type: "assistant", message: { id: "m1", content: [{ type: "text", text }] } } });
const reply = (files: Record<string, string>, usd = 0.25): Step[] => [...Object.entries(files).map(([p, c]) => edit(p, c)), result(usd)];
const verdict = (item: string, score: number) => JSON.stringify({ item, score, gap: score < 3 ? "a gap" : "" });
const many = (r: Step[]): Step[][] => Array.from({ length: 30 }, () => r);
const play = (replies: Step[][]) =>
  writeFileSync(
    scriptPath,
    JSON.stringify({
      roles: {
        builder: { replies },
        grader: { replies: many([say(["criterion-1", "card:login", "scope"].map((i) => verdict(i, 5)).join("\n")), result(0.1)]) },
        reviewer: { replies: many([say("Nothing to report."), result(0.1)]) },
        "visual-judge": { replies: many([say("Nothing to report."), result(0.1)]) },
      },
    }),
  );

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

const ticketText = (title: string, blockedBy = "", checks = ["test"]) =>
  `title: ${title}\ncites: login\nblocked_by: ${blockedBy}\nstories: 1\ntouches: ${title.toLowerCase().replaceAll(" ", "-")}\n\n## What to build\n\nBuild ${title}.\n\n## Acceptance criteria\n\n- [ ] ${title} works.\n\n## Checks\n\n${checks.map((c) => `- \`make ${c}\``).join("\n")}\n`;

const touching = (title: string) => ticketText(title).replace(/touches: .*/, "touches: shared");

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
  void (async () => {
    for (;;) if ((await reader.read()).done) return;
  })();
  void new Response(server.stderr as ReadableStream).text();
}

/** A decided card `login`, a spec, tickets, a target repository with a main line, and the tickets placed. */
async function project(tickets: Record<string, string>, targets: Record<string, string>, replies: Step[][]) {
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
  await ok(["ticket", "place", "login"]);
  return dir;
}

interface Ev {
  type: string;
  [k: string]: unknown;
}
const jsonl = (name: string): Ev[] => {
  const f = join(proj, ".werk", name);
  return existsSync(f) ? readFileSync(f, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l) as Ev) : [];
};
const passEnds = (ticket: string) => jsonl("board.jsonl").filter((e) => e.type === "board:pass-ended" && e.id === ticket);
/** The pass and check steps of the pipeline log, from their ended events. */
const steps = (): Ev[] => {
  const byId = new Map<string, Ev>();
  for (const e of jsonl("pipeline.jsonl")) {
    if (e.type === "pipeline:started") byId.set(String(e.step), { id: e.step, kind: e.kind, label: e.label, parent: e.parent });
    else if (e.type === "pipeline:ended") {
      const known = byId.get(String(e.step)) ?? { id: e.step };
      byId.set(String(e.step), { ...known, ...e, id: e.step, kind: known.kind });
    }
  }
  return [...byId.values()];
};
const builderPrompts = () => readRecords(scriptPath).filter((r) => r.kind === "message" && r.role === "builder").map((r) => String(r.text ?? ""));
const list = () => ok(["ticket", "list"]);

/** Runs to the end of the run and returns what `werk run --wait` printed. */
async function runToEnd() {
  const r = await werk(["run", "login", "--wait"]);
  check(r.code === 0, `werk run login --wait: exit ${r.code}: ${r.err}${r.out}`);
  return r.out;
}
const dump = () => `\nboard: ${JSON.stringify(jsonl("board.jsonl").filter((e) => e.type === "board:pass-ended"))}\npipeline: ${JSON.stringify(steps())}`;

let failure: unknown;
try {
  if (scenario === "37.1") {
    const mark = join(work, "flake-mark");
    const target = await project(
      { "01-one.md": ticketText("One", "", ["typecheck", "test", "lint"]) },
      {
        typecheck: "true",
        lint: "true",
        // Pass 1 is red on code. On pass 2 the unit test is red once for a timing flake, then green on the rerun.
        test: `if [ ! -f good.txt ]; then echo "good.txt is missing"; exit 1; fi; if [ ! -f ${mark} ]; then touch ${mark}; echo "an unlucky timing"; exit 1; fi`,
      },
      [reply({ "bad.txt": "x\n" }), reply({ "good.txt": "y\n" })],
    );
    const out = await runToEnd();
    const ends = passEnds("login/01");
    check(ends.length === 2, `two passes ended: ${dump()}`);
    check(ends[0]?.result === "red", `pass 1 is red: ${dump()}`);
    check(ends[1]?.result === "green", `pass 2 is green: ${dump()}`);
    check(/login\/01 One: 2 passes/.test(out), `digest: ${out}`);
    check(existsSync(join(target, "good.txt")), "the work is on the main line");
    const all = steps();
    const p2 = all.filter((s) => String(s.id ?? "").startsWith("login-01.b1.p2"));
    const rec = (id: string) => p2.find((s) => s.id === id);
    const flaky = p2.filter((s) => s.cause === "flaky");
    check(flaky.length === 1 && flaky[0]?.id === "login-01.b1.p2.check-test" && flaky[0]?.result === "red", `the unit test record shows the cause flaky: ${JSON.stringify(p2)}`);
    check(rec("login-01.b1.p2.check-test.rerun")?.result === "green", `the rerun is green: ${JSON.stringify(p2)}`);
    check(p2.some((s) => String(s.id).includes("check-lint")), `pass 2 goes on to lint: ${JSON.stringify(p2)}`);
    check(p2.some((s) => /grad/.test(String(s.id)) || /grad/.test(String(s.kind))), `pass 2 goes on to the grader: ${JSON.stringify(p2)}`);
    check(p2.some((s) => /review/.test(String(s.id)) || /review/.test(String(s.kind))), `pass 2 goes on to the review: ${JSON.stringify(p2)}`);
    check(rec("login-01.b1.p2")?.result === "green" && !rec("login-01.b1.p2")?.cause, `pass 2 record is green with no cause: ${JSON.stringify(p2)}`);
    // Only pass 1 counts toward the cap.
    const counted = ends.filter((e) => e.result === "red" && e.class !== "env" && e.class !== "flaky");
    check(counted.length === 1, `one counted pass: ${dump()}`);
    check(/login\/01\s+One/.test(await list()) && /done \(1\)/.test(await list()), `ticket is done: ${await list()}`);
  } else if (scenario === "37.2") {
    const target = await project(
      { "01-one.md": ticketText("One") },
      { test: 'echo "(fail) adds an item [1.00ms]"; exit 1' },
      [reply({ "one.txt": "1\n" })],
    );
    check(git(target, "show", "main:Makefile").includes("adds an item"), "the main line's tip has the red test");
    const out = await runToEnd();
    const ends = passEnds("login/01");
    check(ends.length === 1 && ends[0]?.result === "green", `pass 1 is green against the base: ${dump()}`);
    const masked = ends[0]?.masked as { check: string; tests: string[] }[] | undefined;
    check(JSON.stringify(masked) === JSON.stringify([{ check: "test", tests: ["adds an item"] }]), `masked: ${JSON.stringify(masked)}`);
    const all = steps();
    const t = all.find((s) => s.id === "login-01.b1.p1.check-test");
    check(t?.result === "red" && t?.cause === "inherited", `the red test is inherited from the base: ${JSON.stringify(t)}`);
    check(all.some((s) => /grad/.test(String(s.id)) || /grad/.test(String(s.kind))), "the pass went on to the grader");
    check(all.some((s) => /review/.test(String(s.id)) || /review/.test(String(s.kind))), "the pass went on to the review");
    check(existsSync(join(target, "one.txt")), "the ticket merged");
    const digest = (await werk(["gate", "login"])).out;
    for (const text of [out, digest]) {
      check(/## Tests that merged red[^\n]*\n- login\/01 make test: adds an item/.test(text), `masked section: ${text}`);
      check(/main line red: 1 of \d+ checks \(base 1 of 1, held-out \d+ of \d+\)/.test(text), `measures: ${text}`);
    }
  } else if (scenario === "37.3") {
    const target = await project(
      { "01-one.md": ticketText("One") },
      { test: 'if grep -q ENV x.txt; then echo "fork: retry: Resource temporarily unavailable"; fi; echo "code failure"; exit 1' },
      [1, 2, 3, 4].map((n) => reply({ "x.txt": `c${n}\n` })).concat([reply({ "x.txt": "ENV\n" }), reply({ "x.txt": "c6\n" }), reply({ "x.txt": "c7\n" })]),
    );
    void target;
    await runToEnd();
    const ends = passEnds("login/01");
    const classes = ends.map((e) => `${e.result}:${e.class ?? ""}`);
    check(ends.length === 6, `six passes ran: ${dump()}`);
    check(classes[4] === "red:env", `pass 5 is classed env: ${classes}`);
    check(ends.slice(0, 4).every((e) => e.result === "red" && e.class !== "env") && ends[5]?.result === "red" && ends[5]?.class !== "env", `code failures: ${classes}`);
    const p5 = steps().find((s) => s.id === "login-01.b1.p5");
    check(p5?.result === "red" && p5?.cause === "env", `pass 5 record: ${JSON.stringify(p5)}`);
    check(builderPrompts().length === 6, `the build went on to pass 6 and stopped there: ${builderPrompts().length} prompts`);
    const counted = ends.filter((e) => e.result === "red" && e.class !== "env").length;
    check(counted === 5, `five counted passes: ${counted}`);
    const board = await list();
    check(/blocked \(1\)\n\s+login\/01\s+One/.test(board), `ticket is blocked: ${board}`);
    const reason = jsonl("board.jsonl").filter((e) => e.type === "board:moved" && e.id === "login/01").at(-1);
    check(reason?.to === "blocked" && /stuck/.test(String(reason?.reason)) && /cap/.test(String(reason?.reason)), `blocked as stuck with the cap reason: ${JSON.stringify(reason)}`);
  } else if (scenario === "37.4") {
    await project(
      { "01-one.md": ticketText("One") },
      // Red only when a.txt exists, so the base commit is green and nothing is masked.
      { test: 'if [ -f a.txt ]; then echo "(fail) adds an item [1.00ms]"; exit 1; fi' },
      [reply({ "a.txt": "first try\n" }), reply({ "a.txt": "A\n" }), reply({ "a.txt": "A\n" }), reply({ "a.txt": "A\n" }), reply({ "a.txt": "A\n" }), reply({ "a.txt": "A\n" })],
    );
    await runToEnd();
    const ends = passEnds("login/01");
    check(ends.length === 4, `four passes ran, the build stopped after pass 4: ${dump()}`);
    check(ends.every((e) => e.result === "red"), `all red: ${dump()}`);
    const prompts = builderPrompts();
    check(prompts.length === 4, `four prompts: ${prompts.length}`);
    const warned = (t: string) => /repeat/i.test(t) && /different approach/i.test(t);
    check(!warned(prompts[1] ?? "") && !warned(prompts[2] ?? ""), "passes 2 and 3 are not warned");
    check(warned(prompts[3] ?? ""), `pass 4 is told that it repeats an earlier pass: ${prompts[3]}`);
    const stop = jsonl("board.jsonl").filter((e) => e.type === "board:moved" && e.id === "login/01").at(-1);
    check(stop?.to === "blocked" && /stuck/.test(String(stop?.reason)) && /no progress/.test(String(stop?.reason)), `blocked as stuck with no progress: ${JSON.stringify(stop)}`);
    check(/blocked \(1\)\n\s+login\/01\s+One/.test(await list()), `board: ${await list()}`);
  } else if (scenario === "37.5") {
    const target = await project(
      // A and C touch the same module, so the scripted builder serves A fully before C starts; C needs nothing from A.
      { "01-a.md": touching("Ticket A"), "02-b.md": ticketText("Ticket B", "1"), "03-c.md": touching("Ticket C") },
      { test: "test -f good.txt" },
      [1, 2, 3, 4, 5].map((n) => reply({ "bad.txt": `x${n}\n` })).concat([reply({ "good.txt": "y\n" })]),
    );
    const out = await runToEnd();
    const board = await list();
    check(/blocked \(2\)/.test(board) && /login\/01\s+Ticket A/.test(board) && /login\/02\s+Ticket B/.test(board), `A and B are blocked: ${board}`);
    check(/done \(1\)\n\s+login\/03\s+Ticket C/.test(board), `C is done: ${board}`);
    const moved = (id: string) => jsonl("board.jsonl").filter((e) => e.type === "board:moved" && e.id === id).at(-1);
    check(moved("login/01")?.to === "blocked" && /stuck/.test(String(moved("login/01")?.reason)), `A is blocked as stuck: ${JSON.stringify(moved("login/01"))}`);
    check(/login\/02/.test(board) && !jsonl("board.jsonl").some((e) => e.type === "board:build-started" && e.id === "login/02"), "B never built");
    check(existsSync(join(target, "good.txt")), "C is on the main line");
    check(git(target, "log", "--first-parent", "--format=%s", "main").includes("login/03"), "main line holds the merge of C");
    const digest = (await werk(["gate", "login"])).out;
    for (const text of [out, digest]) {
      const m = /## Parked tickets\n([^\n]*)\n?([^\n]*)/.exec(text);
      check(m, `a parked section: ${text}`);
      check(/login\/01 Ticket A: stuck/.test(m?.[1] ?? ""), `parked lists A with its reason: ${m?.[0]}`);
      check(/login\/02/.test(m?.[1] ?? "") && /wait/.test(m?.[1] ?? ""), `it shows B waits on A: ${m?.[0]}`);
    }
  } else throw new Error(`unknown scenario ${scenario}`);
  console.log(`ok ${scenario}`);
} catch (e) {
  failure = e;
} finally {
  server?.kill();
  const pid = (() => {
    const f = join(proj, ".werk", "core.json");
    return existsSync(f) ? Number(/"pid":(\d+)/.exec(readFileSync(f, "utf8"))?.[1]) : 0;
  })();
  if (pid) try { process.kill(pid, "SIGTERM"); } catch {}
  if (!failure) rmSync(work, { recursive: true, force: true });
}
if (failure) {
  console.log(String((failure as Error).message ?? failure));
  process.exit(1);
}
process.exit(0);
