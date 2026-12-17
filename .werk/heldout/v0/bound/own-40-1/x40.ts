// v0/40 build steps: the held-out step on a ticket's candidate (step author, binder, kept tests, gate),
// on a copy of the base project, with a scripted step author, binder and builder, and a real target repository.
// Usage: bun x40.ts <scenario>   (WERK_BASE is the base project; WERK_ROOT is the checkout)
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { readRecords } from "@werk/fake-agent";

const root = process.env.WERK_ROOT as string;
const base = process.env.WERK_BASE as string;
if (!root || !base) throw new Error("WERK_ROOT and WERK_BASE must be set");
const cli = `${root}/core/program/src/cli.ts`;
const scenario = process.argv[2] as string;
const here = `${root}/.werk-heldout`;

const work = realpathSync(mkdtempSync(join(tmpdir(), "x40-")));
const proj = join(work, "proj");
cpSync(base, proj, { recursive: true });
const scriptPath = join(work, "script.json");
const teePath = `${scriptPath}.stdin.jsonl`;

const env: Record<string, string> = {
  ...(process.env as Record<string, string>),
  BUN_OPTIONS: `--tsconfig-override=${here}/m25_tsconfig.json`,
  PATH: [`${here}/x40-bin`, ...(process.env.PATH ?? "").split(delimiter)].join(delimiter),
  WERK_FAKE_SCRIPT: scriptPath,
  WERK_TREE_PORT_FIRST: process.env.WERK_PORT_FIRST ?? "41000",
  WERK_TREE_PORT_LAST: process.env.WERK_PORT_LAST ?? "41099",
  WERK_TREE_PORT_SIZE: "10",
  WERK_TREE_PORTS_DIR: join(work, "ports"),
  ...(scenario === "40.3" ? { WERK_HELD_BINDER_LIMIT_MS: "4000" } : {}),
};
delete env.WERK_SESSION;

type Step = Record<string, unknown>;
const result = (usd = 0.25): Step => ({ event: { type: "result", subtype: "success", is_error: false, total_cost_usd: usd, duration_ms: 10 } });
const edit = (path: string, content: string): Step => ({ edit: { path, content } });
const say = (text: string): Step => ({ event: { type: "assistant", message: { id: "m1", content: [{ type: "text", text }] } } });
const verdict = (item: string, score: number) => JSON.stringify({ item, score, gap: score < 3 ? "a gap" : "" });
const many = (r: Step[]): Step[][] => Array.from({ length: 30 }, () => r);
const reply = (files: Record<string, string>): Step[] => [...Object.entries(files).map(([p, c]) => edit(p, c)), result()];

interface Roles {
  builder: Step[][];
  author: Step[][];
  binder: Step[][];
}
const play = (r: Roles) =>
  writeFileSync(
    scriptPath,
    JSON.stringify({
      roles: {
        builder: { replies: r.builder },
        "step-author": { replies: r.author },
        binder: { replies: r.binder },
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

const WHAT = "A search box that updates the results as the user types.";
const ticketText = (title: string, what = `Build ${title}.`) =>
  `title: ${title}\ncites: login\nblocked_by: \nstories: 1\ntouches: ${title.toLowerCase().replaceAll(" ", "-")}\n\n## What to build\n\n${what}\n\n## Acceptance criteria\n\n- [ ] ${title} works.\n\n## Checks\n\n- \`make test\`\n`;

let server: ReturnType<typeof Bun.spawn> | undefined;
let url = "";
async function serve() {
  server = Bun.spawn([process.execPath, cli, "serve"], { cwd: proj, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const reader = (server.stdout as ReadableStream<Uint8Array>).getReader();
  const dec = new TextDecoder();
  let seen = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) throw new Error(`FAIL: werk serve ended before it served: ${seen}`);
    seen += dec.decode(value, { stream: true });
    const m = /serving .* at (http:\/\/\S+)/.exec(seen);
    if (m) {
      url = m[1] as string;
      break;
    }
  }
  void (async () => {
    for (;;) if ((await reader.read()).done) return;
  })();
  void new Response(server.stderr as ReadableStream).text();
}

let target = "";
/** A decided card `login`, one ticket, a target repository with a main line, and the ticket placed. */
async function project(r: Roles, what = WHAT) {
  play(r);
  await serve();
  await ok(["add", "login", "--title", "Login", "--why", "People sign in.", "--parent", "what", "--who", "you", "--unchallenged", "no other way to sign in was weighed", "--actor", "you"]);
  await ok(["accept", "login", "--actor", "you"]);
  await ok(["kill", "login", "--form", "revisit", "--actor", "you"]);
  await ok(["status", "login", "decided", "--actor", "you"]);
  const plan = join(proj, ".werk", "plan", "login");
  mkdirSync(join(plan, "tickets"), { recursive: true });
  writeFileSync(join(plan, "tickets", "01-one.md"), ticketText("One", what));
  writeFileSync(join(plan, "spec.md"), "## User stories\n\n1. As a person, I want it.\n");
  target = join(work, "target");
  mkdirSync(target);
  git(target, "init", "-q", "-b", "main");
  writeFileSync(join(target, "Makefile"), "test:\n\t@true\n");
  writeFileSync(join(target, "README"), "target\n");
  git(target, "add", "-A");
  git(target, "commit", "-q", "-m", "start");
  await ok(["target", target]);
  await ok(["ticket", "place", "login"]);
}

interface Ev {
  type: string;
  [k: string]: unknown;
}
const readLines = (file: string): Ev[] =>
  existsSync(file) ? readFileSync(file, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l) as Ev) : [];
const jsonl = (name: string): Ev[] => readLines(join(proj, ".werk", name));
const passEnds = () => jsonl("board.jsonl").filter((e) => e.type === "board:pass-ended" && e.id === "login/01");
interface Line { step: string; text: string; result: string; note: string }
/** What the held-out step reported for each pass: the lines of its board events, by pass. */
const heldEvents = () => jsonl("board.jsonl").filter((e) => e.type === "board:held-out" && e.id === "login/01") as (Ev & { pass: number; lines: Line[] })[];
const lineOf = (pass: number, step: string) => heldEvents().find((e) => e.pass === pass)?.lines.find((l) => l.step === step);
const prompts = (role: string) => readRecords(scriptPath).filter((r) => r.kind === "message" && r.role === role).map((r) => String(r.text ?? ""));
const launches = (role: string) => readRecords(scriptPath).filter((r) => r.kind === "launch" && r.role === role);
const teeOf = (role: string) => readLines(teePath).filter((l) => l.role === role).map((l) => String(l.line)).join("\n");
const dump = () => `\nheld: ${JSON.stringify(heldEvents())}\npasses: ${JSON.stringify(passEnds())}`;
async function boardView() {
  const r = await fetch(`${url}/api/board.list`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  const body = (await r.json()) as { ok: boolean; result: { tickets: { id: string; column: string; passes: number; held?: Line[] }[]; runs: { digest: string }[] } };
  check(body.ok, `board.list answered: ${JSON.stringify(body)}`);
  return body.result;
}
const keptFolder = () => join(proj, ".werk", "held-out");

async function runToEnd() {
  const r = await werk(["run", "login", "--wait"]);
  check(r.code === 0, `werk run login --wait: exit ${r.code}: ${r.err}${r.out}`);
  return r.out;
}

// The files of a binder that binds the given steps: a setup script that builds a git repository, a run script, and one test for each step.
const SETUP_GIT = 'mkdir -p "$WERK_HELD_BASE/project"\ngit -C "$WERK_HELD_BASE/project" init -q\n';
const runSh = 'sh "$(dirname "$0")/$1.check.sh"\n';
const copyBase = 'work=$(mktemp -d)\ncp -R "$WERK_HELD_BASE" "$work/copy"\ntest -d "$work/copy/project/.git" || { echo "the copy has no repository"; exit 2; }\n';
const report = (step: string, status = "bound") => say(`{"step":"${step}","status":"${status}","note":"n"}`);
const binds = (tests: Record<string, string>, setup = SETUP_GIT, extra: Step[] = []): Step[] => [
  edit("held-out/setup.sh", setup),
  edit("held-out/run.sh", runSh),
  ...Object.entries(tests).map(([id, body]) => edit(`held-out/${id}.check.sh`, `${copyBase}${body}\n`)),
  ...extra,
  ...Object.keys(tests).map((id) => report(id)),
  result(0.2),
];
const authorSays = (...steps: string[]): Step[][] => [[say(steps.join("\n\n")), result(0.1)]];

let failure: unknown;
try {
  if (scenario === "40.1") {
    const S1 = "Given a search box with a list of results\nWhen the user types a letter\nThen the results change to match the letter";
    await project({
      // Pass 1 does not make the file that the step wants; pass 2 does.
      builder: [reply({ "one.txt": "1\n" }), reply({ "results.txt": "x\n" })],
      author: authorSays(S1),
      binder: [binds({ s1: '# SRC-MARKER-7731\ntest -f "$WERK_HELD_CHECKOUT/results.txt" || { echo "the results did not change"; exit 1; }' })],
    });
    await runToEnd();
    // The step is written from the brief and the cited cards.
    const authorSaw = teeOf("step-author");
    check(authorSaw.includes("search box that updates the results as the user types"), `the author reads the brief: ${authorSaw.slice(0, 300)}`);
    check(authorSaw.includes("People sign in"), "the author reads the cited card");
    const stored = readdirSync(keptFolder()).map((d) => join(keptFolder(), d, "steps.json")).find((f) => existsSync(f));
    check(stored !== undefined && JSON.parse(readFileSync(stored, "utf8")).steps[0].text === S1, `the steps are kept: ${stored}`);
    // Pass 1: the step is run on the first candidate and shows red on the board.
    const first = lineOf(1, "s1");
    check(first?.result === "red", `the step is red on pass 1: ${dump()}`);
    check(first?.text === S1, "the red line carries the step's text");
    check(passEnds()[0]?.result === "red", `pass 1 fails on the red step: ${dump()}`);
    // Pass 2: the builder reads the words of the step and what the test saw, never test code.
    const b = prompts("builder");
    check(b.length === 2, `two builder passes: ${b.length}`);
    check((b[1] ?? "").includes(S1), "the next pass brief holds the step's words");
    check((b[1] ?? "").includes("the results did not change"), "the next pass brief holds what the test saw");
    check(!(b[1] ?? "").includes("SRC-MARKER-7731") && !(b[1] ?? "").includes("WERK_HELD_CHECKOUT") && !(b[1] ?? "").includes("mktemp"), "the brief holds no test code");
    // The same step runs again with no new binder session, and shows green.
    check(launches("binder").length === 1, `one binder session for two passes: ${launches("binder").length}`);
    check(lineOf(2, "s1")?.result === "green", `the step is green on pass 2: ${dump()}`);
    const view = await boardView();
    check(view.tickets[0]?.column === "done" && view.tickets[0]?.held?.[0]?.result === "green", `the board shows the step green: ${JSON.stringify(view.tickets[0])}`);
  } else if (scenario === "40.2") {
    const S1 = "Given the project as it was\nWhen the user looks at the readme\nThen the readme is there";
    const S2 = "Given the finished ticket\nWhen the user looks for the result file\nThen the result file is there";
    await project({
      builder: [reply({ "one.txt": "1\n" }), reply({ "two.txt": "2\n" })],
      author: authorSays(S1, S2),
      binder: [
        binds({
          s1: 'test -f "$WERK_HELD_CHECKOUT/README"',
          s2: 'test -f "$WERK_HELD_CHECKOUT/done.txt" || { echo "done.txt is missing"; exit 1; }',
        }),
      ],
    });
    await runToEnd();
    check(lineOf(1, "s1")?.result === "left" && /base commit/.test(lineOf(1, "s1")?.note ?? ""), `step one is green on the base commit too and leaves the gate: ${dump()}`);
    check(lineOf(1, "s2")?.result === "red", `step two is red on pass 1: ${dump()}`);
    const b = prompts("builder");
    check(b.length === 2, `two builder passes: ${b.length}`);
    check((b[1] ?? "").includes(S2) && (b[1] ?? "").includes("done.txt is missing"), "step two goes back as its text and what the test saw");
    check(!(b[1] ?? "").includes(S1), "step one, which left the gate, does not go back");
    check(lineOf(2, "s2")?.result === "left" && /red on two passes/.test(lineOf(2, "s2")?.note ?? ""), `step two leaves the gate when it is red again: ${dump()}`);
    check(launches("binder").length === 1, "no second binder");
    const view = await boardView();
    check(view.tickets[0]?.column === "done" && view.tickets[0]?.passes === 2, `the ticket merges: ${JSON.stringify(view.tickets[0])}`);
    check(git(target, "log", "--format=%s", "--", "two.txt") !== "", "the work of pass 2 is on the main line");
    const digest = view.runs[0]?.digest ?? "";
    check(/s2/.test(digest) && /red on two passes/.test(digest), `the digest lists step two as red: ${digest}`);
  } else if (scenario === "40.3") {
    const S1 = "Given a search box\nWhen the user types\nThen the results change";
    const tgt = join(work, "target");
    // While the first binder is slow, the main line moves with a change that conflicts with the ticket's work, so the merge sends the ticket back for a second pass.
    const moveMain = `cd "${tgt}" && printf 'main\\n' > README && git add README && git -c user.name=t -c user.email=t@t commit -q -m 'main moves'`;
    await project({
      builder: [reply({ "README": "ticket\n" }), reply({ "README": "resolved\n" })],
      author: authorSays(S1),
      // The first binder is slow, past its limit; the second one is quick.
      binder: [[{ run: moveMain }, { wait: 30000 }, result()], binds({ s1: 'grep -q resolved "$WERK_HELD_CHECKOUT/README"' })],
    });
    await runToEnd();
    const first = heldEvents()[0]?.lines[0];
    check(first?.result === "not-run" && /time limit/.test(first.note), `the step is not run, with the time limit as the reason: ${dump()}`);
    check(heldEvents().slice(0, 1).every((e) => e.lines.every((l) => l.result !== "red")), `no step is red: ${dump()}`);
    check(passEnds()[0]?.result === "green", `the pass is green: ${dump()}`);
    check(git(tgt, "log", "--format=%s", "-n", "5").includes("main moves"), "the main line moved during the pass");
    // The next candidate: the ticket came back from the merge and its next pass reaches the held-out steps.
    check(passEnds().length === 2, `a second pass ran: ${dump()}`);
    check(launches("binder").length === 2, `a new binder session tries the not-run step again: ${launches("binder").length}`);
    const second = heldEvents()[1]?.lines[0];
    check(second?.result === "green", `the step has a result on the next candidate: ${dump()}`);
  } else if (scenario === "40.4") {
    const S1 = "Given a search box\nWhen the user types\nThen the results change";
    await project({
      builder: [reply({ "one.txt": "1\n" })],
      author: authorSays(S1),
      // The binder edits a product file, and its test would be red.
      binder: [binds({ s1: "exit 1" }, SETUP_GIT, [edit("README", "fitted to the test\n")])],
    });
    await runToEnd();
    const line = lineOf(1, "s1");
    check(line?.result === "not-run" && /void/.test(line.note) && line.note.includes("README"), `the report is void and the step is not run: ${dump()}`);
    check(heldEvents().every((e) => e.lines.every((l) => l.result !== "red" && l.result !== "green")), `no step is green or red: ${dump()}`);
    check(passEnds().length === 1 && passEnds()[0]?.result === "green", `the pass does not fail: ${dump()}`);
    check(readFileSync(join(target, "README"), "utf8") === "target\n", "the product file is as the target has it");
    check(!existsSync(join(keptFolder(), "login-01", "tests")) && readdirSync(keptFolder()).every((d) => !existsSync(join(keptFolder(), d, "tests"))), "nothing the binder wrote is kept");
  } else if (scenario === "40.5") {
    const S1 = "Given a fresh project\nWhen the user starts the server and sends a request with the token\nThen the server answers";
    const S2 = "Given a fresh project\nWhen the user starts the server a second time in another project\nThen the server answers there too";
    const R = root;
    const setup = `set -e
export BUN_OPTIONS="--tsconfig-override=${R}/.werk-heldout/m25_tsconfig.json"
cd "$WERK_HELD_BASE"
git init -q
bun "${R}/core/program/src/cli.ts" serve --quiet >/dev/null 2>&1 &
pid=$!
i=0
until [ -f .werk/core.json ] && grep -q '"port":[0-9]' .werk/core.json 2>/dev/null; do
  i=$((i + 1))
  if [ $i -gt 600 ]; then kill $pid 2>/dev/null; echo "serve did not start" >&2; exit 1; fi
  sleep 0.1
done
cpid=$(sed -E 's/.*"pid":([0-9]+).*/\\1/' .werk/core.json)
kill -TERM "$cpid" 2>/dev/null || true
kill -TERM $pid 2>/dev/null || true
wait $pid 2>/dev/null || true
j=0
while kill -0 "$cpid" 2>/dev/null && [ $j -lt 100 ]; do j=$((j + 1)); sleep 0.1; done
exit 0
`;
    const test = (mine: string, other: string) => `export BUN_OPTIONS="--tsconfig-override=${R}/.werk-heldout/m25_tsconfig.json"
work=$(mktemp -d)
cp -R "$WERK_HELD_BASE/." "$work/"
test -d "$work/.git" || { echo "the copy has no repository"; exit 2; }
test -d "$work/.werk" || { echo "the copy has no map"; exit 2; }
test ! -e "$work/${other}" && test ! -e "$WERK_HELD_BASE/${other}" || { echo "the project holds a mark of the other step"; exit 2; }
cd "$work"
touch "$work/${mine}"
bun "${R}/core/program/src/cli.ts" serve --quiet >"$work/serve.out" 2>&1 &
pid=$!
i=0
until [ -f .werk/core.json ] && grep -q '"port":[0-9]' .werk/core.json 2>/dev/null; do
  i=$((i + 1))
  if [ $i -gt 600 ]; then kill $pid 2>/dev/null; echo "the server did not start: $(cat "$work/serve.out")"; exit 3; fi
  kill -0 $pid 2>/dev/null || { echo "the server exited: $(cat "$work/serve.out")"; exit 3; }
  sleep 0.1
done
cpid=$(sed -E 's/.*"pid":([0-9]+).*/\\1/' .werk/core.json)
port=$(sed -E 's/.*"port":([0-9]+).*/\\1/' .werk/core.json)
token=$(curl -s "http://127.0.0.1:$port/" | sed -n 's/.*name="werk-token" content="\\([^"]*\\)".*/\\1/p')
code=$(curl -s -o "$work/resp" -w '%{http_code}' -X POST -H "x-werk-token: $token" -H 'content-type: application/json' -d '{}' "http://127.0.0.1:$port/api/board.list")
kill -TERM "$cpid" 2>/dev/null; kill -TERM $pid 2>/dev/null
[ -n "$token" ] || { echo "the page held no token"; exit 3; }
[ "$code" = 200 ] || { echo "the server answered $code"; exit 3; }
test -f "$WERK_HELD_CHECKOUT/one.txt" || { echo "one.txt is missing"; exit 1; }
`;
    await project({
      builder: [reply({ "one.txt": "1\n" })],
      author: authorSays(S1, S2),
      binder: [
        [
          edit("held-out/setup.sh", setup),
          edit("held-out/run.sh", runSh),
          edit("held-out/s1.check.sh", test("s1-mark", "s2-mark")),
          edit("held-out/s2.check.sh", test("s2-mark", "s1-mark")),
          report("s1"),
          report("s2"),
          result(0.2),
        ],
      ],
    });
    await runToEnd();
    for (const id of ["s1", "s2"]) {
      const line = lineOf(1, id);
      check(line !== undefined && (line.result === "green" || line.result === "red"), `${id} ends green or red: ${dump()}`);
      check(!/the copy has no|did not start|exited|held no token|answered|mark of the other|setup script/.test(line?.note ?? ""), `${id} does not end on the project setup: ${line?.note}`);
      check(line?.result === "green", `${id} is green on a candidate that has one.txt: ${dump()}`);
    }
    check(passEnds()[0]?.result === "green", `the pass is green: ${dump()}`);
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
