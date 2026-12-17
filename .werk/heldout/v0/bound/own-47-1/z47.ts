// v0/47 build steps: the money lines of a ticket and the budget of a run, on a copy of the base project,
// with a scripted builder (each reply costs what the step says) and a real target repository.
// Usage: bun z47.ts <scenario>   (WERK_BASE is the base project; WERK_ROOT is the checkout)
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

const root = process.env.WERK_ROOT as string;
const base = process.env.WERK_BASE as string;
if (!root || !base) throw new Error("WERK_ROOT and WERK_BASE must be set");
const cli = `${root}/core/program/src/cli.ts`;
const scenario = process.argv[2] as string;
const here = `${root}/.werk-heldout`;

const work = realpathSync(mkdtempSync(join(tmpdir(), "z47-")));
const proj = join(work, "proj");
cpSync(base, proj, { recursive: true });
const scriptPath = join(work, "script.json");

const env: Record<string, string> = {
  ...(process.env as Record<string, string>),
  BUN_OPTIONS: `--tsconfig-override=${here}/m25_tsconfig.json`,
  PATH: [`${here}/z47-bin`, ...(process.env.PATH ?? "").split(delimiter)].join(delimiter),
  WERK_FAKE_SCRIPT: scriptPath,
  WERK_TREE_PORT_FIRST: process.env.WERK_PORT_FIRST ?? "41000",
  WERK_TREE_PORT_LAST: process.env.WERK_PORT_LAST ?? "41099",
  WERK_TREE_PORT_SIZE: "10",
  WERK_TREE_PORTS_DIR: join(work, "ports"),
};
delete env.WERK_SESSION;

type Step = Record<string, unknown>;
const result = (usd: number): Step => ({ event: { type: "result", subtype: "success", is_error: false, total_cost_usd: usd, duration_ms: 10 } });
const edit = (path: string, content: string): Step => ({ edit: { path, content } });
const say = (text: string): Step => ({ event: { type: "assistant", message: { id: "m1", content: [{ type: "text", text }] } } });
const verdict = (item: string, score: number) => JSON.stringify({ item, score, gap: score < 3 ? "a gap" : "" });
const many = (r: Step[]): Step[][] => Array.from({ length: 30 }, () => r);
/** One builder reply: the files it writes, then the end of its turn at the given cost in dollars. */
const reply = (files: Record<string, string>, usd: number): Step[] => [...Object.entries(files).map(([p, c]) => edit(p, c)), result(usd)];
const play = (builder: Step[][]) =>
  writeFileSync(
    scriptPath,
    JSON.stringify({
      roles: {
        builder: { replies: builder },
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

interface Spec {
  title: string;
  blockedBy?: number[];
  touches?: string;
}
const ticketText = (s: Spec) =>
  `title: ${s.title}\ncites: login\nblocked_by: ${(s.blockedBy ?? []).join(", ")}\nstories: 1\ntouches: ${s.touches ?? s.title.toLowerCase().replaceAll(" ", "-")}\n\n## What to build\n\nBuild ${s.title}.\n\n## Acceptance criteria\n\n- [ ] ${s.title} works.\n\n## Checks\n\n- \`make test\`\n`;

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

/** A decided card `login`, the tickets (file 01, 02, ...), a target repository whose test fails once bad.txt exists, and the tickets placed. */
async function project(specs: Spec[], builder: Step[][]) {
  play(builder);
  await serve();
  await ok(["add", "login", "--title", "Login", "--why", "People sign in.", "--parent", "what", "--who", "you", "--unchallenged", "no other way to sign in was weighed", "--actor", "you"]);
  await ok(["accept", "login", "--actor", "you"]);
  await ok(["kill", "login", "--form", "revisit", "--actor", "you"]);
  await ok(["status", "login", "decided", "--actor", "you"]);
  const plan = join(proj, ".werk", "plan", "login");
  mkdirSync(join(plan, "tickets"), { recursive: true });
  specs.forEach((s, i) => writeFileSync(join(plan, "tickets", `${String(i + 1).padStart(2, "0")}-t.md`), ticketText(s)));
  writeFileSync(join(plan, "spec.md"), "## User stories\n\n1. As a person, I want it.\n");
  const dir = join(work, "target");
  mkdirSync(dir);
  git(dir, "init", "-q", "-b", "main");
  writeFileSync(join(dir, "Makefile"), "test:\n\t@test ! -f bad.txt\n");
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
const boardEvents = (): Ev[] => {
  const f = join(proj, ".werk", "board.jsonl");
  return existsSync(f) ? readFileSync(f, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l) as Ev) : [];
};
const ofTicket = (id: string, type: string) => boardEvents().filter((e) => e.type === type && e.id === id);
/** The last column a ticket moved to, and the reason of that move. */
const lastMove = (id: string) => ofTicket(id, "board:moved").at(-1);
const dump = () =>
  `\nevents: ${JSON.stringify(boardEvents().filter((e) => /moved|pass-ended|over-budget|budget-spent/.test(e.type)).map((e) => [e.type, e.id, e.to, e.cost, e.reason, e.total]))}`;
const T = (n: number) => `login/${String(n).padStart(2, "0")}`;

async function runToEnd(extra: string[] = []) {
  const r = await werk(["run", "login", ...extra, "--wait"]);
  check(r.code === 0, `werk run login --wait: exit ${r.code}: ${r.err}${r.out}`);
  return r.out;
}
const good = (n: number, usd = 1) => reply({ [`f${n}.txt`]: `${n}\n` }, usd);
const bad = (usd: number) => reply({ "bad.txt": "x\n" }, usd);

let failure: unknown;
try {
  if (scenario === "47.1") {
    // 01 and 02 go green one after the other; T (03) shares a module with V (05) so that V starts after T parks; U (04) needs T.
    await project(
      [{ title: "A" }, { title: "B", blockedBy: [1] }, { title: "T", blockedBy: [2], touches: "shared" }, { title: "U", blockedBy: [3] }, { title: "V", blockedBy: [2], touches: "shared" }],
      [good(1), good(2), bad(70), good(5)],
    );
    const out = await runToEnd();
    const move = lastMove(T(3));
    check(move?.to === "blocked" && /money ceiling/.test(String(move.reason)), `T ends with money ceiling and is parked: ${dump()}`);
    const list = await ok(["ticket", "list"]);
    check(/blocked[^\n]*\n(?:.*\n)*?\s+login\/03\b/.test(list), `T shows as parked in blocked: ${list}`);
    const u = lastMove(T(4));
    check(u === undefined || u.to === "blocked", `U stays blocked: ${dump()}`);
    check(!ofTicket(T(4), "board:build-started").length, `no build of U started: ${dump()}`);
    check(lastMove(T(5))?.to === "done", `V goes on and merges: ${dump()}`);
    check(lastMove(T(1))?.to === "done" && lastMove(T(2))?.to === "done", "A and B are green");
    check(/money ceiling/.test(out), `the digest names the money ceiling: ${out}`);
  } else if (scenario === "47.2") {
    // Five tickets that cost 10 each are green, so the flag line is 30 and the stop line 100; T costs 35 on its first pass.
    await project(
      [1, 2, 3, 4, 5].map((i) => ({ title: `G${i}` })).concat([{ title: "T", blockedBy: [1, 2, 3, 4, 5] } as never]),
      [good(1, 10), good(2, 10), good(3, 10), good(4, 10), good(5, 10), bad(35), good(6, 0.25)],
    );
    const out = await runToEnd();
    const flagged = ofTicket(T(6), "board:over-budget");
    check(flagged.length === 1 && flagged[0]?.total === 35, `T shows one over-budget event at 35: ${dump()}`);
    check(ofTicket(T(6), "board:pass-ended").length === 2, `T goes on with the next pass: ${dump()}`);
    check(lastMove(T(6))?.to === "done", `T is not parked and merges: ${dump()}`);
    check(/tickets over the money flag line: 1, 1 of them went green/.test(out), `the digest counts T over the flag line and green: ${out}`);
    check(/G2 of run \S+ is open/.test(out), `G2 opens on the digest: ${out}`);
  } else if (scenario === "47.3") {
    await project([{ title: "A" }, { title: "B", blockedBy: [1] }, { title: "T", blockedBy: [2] }], [good(1), good(2), bad(25), bad(45)]);
    await runToEnd();
    const flagged = ofTicket(T(3), "board:over-budget");
    check(flagged.length === 1 && flagged[0]?.total === 25, `T shows an over-budget event at 25: ${dump()}`);
    const ends = ofTicket(T(3), "board:pass-ended");
    check(ends.length === 2, `T goes on to a second pass and stops there: ${dump()}`);
    const move = lastMove(T(3));
    check(move?.to === "blocked" && /money ceiling/.test(String(move.reason)), `T ends with money ceiling after the 70: ${dump()}`);
  } else if (scenario === "47.4") {
    // 01 and 02 build at once. 03 and 04 wait on 01's module, 05 on 02's; each of the first two costs 60, past the budget of 50.
    await project(
      [{ title: "One", touches: "m1" }, { title: "Two", touches: "m2" }, { title: "Three", touches: "m1" }, { title: "Four", touches: "m1" }, { title: "Five", touches: "m2" }],
      [good(1, 60), good(2, 60), good(3, 1), good(4, 1), good(5, 1)],
    );
    const out = await runToEnd(["--budget", "50"]);
    check(lastMove(T(1))?.to === "done" && lastMove(T(2))?.to === "done", `the two builds in flight finish and merge: ${dump()}`);
    for (const n of [3, 4, 5]) check(ofTicket(T(n), "board:build-started").length === 0 && lastMove(T(n))?.to !== "building", `no build starts for ${T(n)}: ${dump()}`);
    check(/G2 of run \S+ is open/.test(out), `G2 opens on the digest: ${out}`);
    const notBuilt = /## Tickets not built\n((?:- .*\n?)+)/.exec(out)?.[1] ?? "";
    for (const n of [3, 4, 5]) check(notBuilt.includes(T(n)), `the digest lists ${T(n)} as not built: ${out}`);
    check(/## Run budget\n- .*\$50\.00/.test(out), `the digest names the budget as the reason: ${out}`);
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
