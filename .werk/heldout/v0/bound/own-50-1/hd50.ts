// v0/50 steps: held-out steps stay fair, and the final run on the merged tree.
// Each scenario runs this checkout's own server and command line on a copy of the base project, with a scripted fake agent
// for the builder, the grader, the reviewer, the step author and the binder. Usage: bun hd50.ts <scenario>
// (WERK_BASE is the base project; WERK_ROOT is the checkout.)
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

const root = process.env.WERK_ROOT as string;
const base = process.env.WERK_BASE as string;
if (!root || !base) throw new Error("WERK_ROOT and WERK_BASE must be set");
const cli = `${root}/core/program/src/cli.ts`;
const scenario = process.argv[2] as string;
const { call } = (await import(`${root}/core/program/src/wire-client.ts`)) as { call: (url: string, op: string, input: unknown) => Promise<any> };

const work = realpathSync(mkdtempSync(join(tmpdir(), "hd50-")));
const proj = join(work, "proj");
cpSync(base, proj, { recursive: true });
const scriptPath = join(work, "script.json");
const marks = join(work, "marks");
mkdirSync(marks);

const first = Number(process.env.WERK_PORT_FIRST);
const last = Number(process.env.WERK_PORT_LAST);
if (!Number.isInteger(first) || !Number.isInteger(last)) throw new Error("WERK_PORT_FIRST and WERK_PORT_LAST must be set");

type Step = Record<string, unknown>;
const result = (usd = 0.25): Step => ({ event: { type: "result", subtype: "success", is_error: false, total_cost_usd: usd, duration_ms: 10 } });
const edit = (path: string, content: string): Step => ({ edit: { path, content } });
const run = (cmd: string): Step => ({ run: cmd });
const say = (text: string): Step => ({ event: { type: "assistant", message: { id: "m1", content: [{ type: "text", text }] } } });
const ok = (files: Record<string, string>): Step[] => [...Object.entries(files).map(([p, c]) => edit(p, c)), result()];
const verdict = (item: string) => JSON.stringify({ item, score: 5, gap: "" });
const PASS_ALL = [say(["criterion-1", "card:login", "scope"].map(verdict).join("\n")), result(0.1)];
const quiet = (): Step[][] => Array.from({ length: 30 }, () => [say("Nothing to report."), result(0.1)]);
const go = (name: string) => join(marks, name);
/** Blocks the fake agent's session until the test creates the named mark; the first mark tells the test that the session runs. */
const hold = (name: string) => run(`touch ${marks}/${name}.$(basename "$PWD"); until [ -f ${marks}/${name}.go ]; do sleep 0.05; done`);

interface Roles {
  builder: Step[][];
  author: Step[][];
  binder: Step[][];
}
function play(roles: Roles): void {
  writeFileSync(
    scriptPath,
    JSON.stringify({
      roles: {
        builder: { replies: roles.builder },
        grader: { replies: Array.from({ length: 30 }, () => PASS_ALL) },
        reviewer: { replies: quiet() },
        "visual-judge": { replies: quiet() },
        "step-author": { replies: roles.author },
        binder: { replies: roles.binder },
      },
    }),
  );
}

const env: Record<string, string> = {
  ...(process.env as Record<string, string>),
  BUN_OPTIONS: `--tsconfig-override=${root}/.werk-heldout/m25_tsconfig.json`,
  PATH: [`${root}/testing/fake-agent/bin`, ...(process.env.PATH ?? "").split(delimiter)].join(delimiter),
  WERK_FAKE_SCRIPT: scriptPath,
  WERK_PROBE_URL: "off",
  WERK_MACHINE_LOAD: "0",
  WERK_TREE_PORT_FIRST: String(first),
  WERK_TREE_PORT_LAST: String(last),
  WERK_TREE_PORT_SIZE: "10",
  WERK_TREE_PORTS_DIR: join(work, "ports"),
};
delete env.WERK_SESSION;

const git = (cwd: string, ...args: string[]) =>
  Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, stdout: "pipe", stderr: "pipe" }).stdout.toString().trim();

let lastWait = "";
async function werk(args: string[]) {
  const p = Bun.spawn([process.execPath, cli, ...args], { cwd: proj, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  if (args.includes("--wait")) lastWait = `${out}${err}`;
  return { out, err: err.replace(/^Internal error: directory mismatch.*\n/gm, ""), code };
}
async function must(args: string[]) {
  const r = await werk(args);
  if (r.code !== 0) throw new Error(`FAIL: werk ${args.join(" ")} exit ${r.code}: ${r.err}${r.out}`);
  return r.out;
}
function check(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`FAIL: ${msg}`);
}
async function until<T>(read: () => T | undefined | false | Promise<T | undefined | false>, what: string, ms = 90000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await read();
    if (v) return v;
    if (Date.now() > end) throw new Error(`FAIL: timed out waiting for ${what}`);
    await Bun.sleep(50);
  }
}

const ticketText = (title: string, blockedBy = "") =>
  `title: ${title}\ncites: login\nblocked_by: ${blockedBy}\nstories: 1\ntouches: ${title.toLowerCase().replaceAll(" ", "-")}\n\n## What to build\n\nBuild ${title}.\n\n## Acceptance criteria\n\n- [ ] ${title} works.\n\n## Checks\n\n- \`make test\`\n`;

let server: ReturnType<typeof Bun.spawn> | undefined;
async function serve(): Promise<void> {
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
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      serverLog += dec.decode(value, { stream: true });
    }
  })();
  void new Response(server.stderr as ReadableStream).text().then((t) => (serverLog += t));
}
let serverLog = "";
const coreUrl = (): string => `http://127.0.0.1:${(JSON.parse(readFileSync(join(proj, ".werk", "core.json"), "utf8")) as { port: number }).port}`;

/** A decided card `login`, tickets as [title, blocked_by], a target repository with a main line, and the tickets placed. */
async function project(tickets: [string, string][]) {
  await serve();
  await must(["add", "login", "--title", "Login", "--why", "People sign in.", "--parent", "what", "--who", "you", "--unchallenged", "no other way to sign in was weighed", "--actor", "you"]);
  await must(["accept", "login", "--actor", "you"]);
  await must(["kill", "login", "--form", "revisit", "--actor", "you"]);
  await must(["status", "login", "decided", "--actor", "you"]);
  const plan = join(proj, ".werk", "plan", "login");
  mkdirSync(join(plan, "tickets"), { recursive: true });
  tickets.forEach(([title, blocked], i) => writeFileSync(join(plan, "tickets", `0${i + 1}-${title.toLowerCase().replaceAll(" ", "-")}.md`), ticketText(title, blocked)));
  writeFileSync(join(plan, "spec.md"), "## User stories\n\n1. As a person, I want it.\n");
  const dir = join(work, "target");
  mkdirSync(dir);
  git(dir, "init", "-q", "-b", "main");
  writeFileSync(join(dir, "Makefile"), "test:\n\t@true\n");
  writeFileSync(join(dir, "README"), "target\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "start");
  await must(["target", dir]);
  await must(["ticket", "place", "login"]);
  return dir;
}

interface Ev {
  type: string;
  [k: string]: any;
}
const boardEvents = (): Ev[] => {
  const f = join(proj, ".werk", "board.jsonl");
  return existsSync(f) ? readFileSync(f, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l) as Ev) : [];
};
const heldEvents = (id: string, type = "board:held-out") => boardEvents().filter((e) => e.type === type && e.id === id);
const passEnds = (id: string) => boardEvents().filter((e) => e.type === "board:pass-ended" && e.id === id);
const board = async () => (await call(coreUrl(), "board.list", {})) as { tickets: Record<string, any>[]; runs: Record<string, any>[] };
const ticket = async (id: string) => (await board()).tickets.find((t) => t.id === id) as Record<string, any>;
const steps = async () => ((await call(coreUrl(), "pipeline.read", {})) as { steps: Record<string, any>[] }).steps;
const records = (): Record<string, any>[] => {
  const f = `${scriptPath}.launches.jsonl`;
  return existsSync(f) ? readFileSync(f, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l)) : [];
};
const launches = (role: string) => records().filter((r) => r.kind === "launch" && r.role === role);
const prompts = (role: string) => records().filter((r) => r.kind === "message" && r.role === role).map((r) => String(r.text ?? ""));
const marked = (prefix: string) => readdirSync(marks).filter((f) => f.startsWith(`${prefix}.`) && !f.endsWith(".go"));
const release = (name: string) => writeFileSync(go(`${name}.go`), "");
const heldFolder = (word: string) => join(proj, ".werk", "held-out", word);
const rows = (lines: Record<string, any>[] | undefined) => (lines ?? []).map((l) => [l.step, l.result]);

// ---- the step author and the binder, scripted ----
const stepText = (what: string) => `Given a project\nWhen the work is done\nThen ${what}`;
const block = (what: string) => `${stepText(what)}\nCards: login`;
const authorSays = (...whats: string[]): Step[] => [say(whats.map(block).join("\n\n")), result(0.1)];
const SETUP = 'mkdir -p "$WERK_HELD_BASE/project"\ngit -C "$WERK_HELD_BASE/project" init -q\n';
const RUN = 'sh "$(dirname "$0")/$1.check.sh"\n';
/** The test of a step: it copies the base project, then runs `look` in the checkout under test. */
const checkScript = (look: string) =>
  `work=$(mktemp -d)\ncp -R "$WERK_HELD_BASE" "$work/copy"\ntest -d "$work/copy/project/.git" || { echo "the copy has no repository"; exit 2; }\ncd "$WERK_HELD_CHECKOUT"\n${look}\n`;
const report = (id: string, status: string, extra: Record<string, string> = {}) => say(JSON.stringify({ step: id, status, ...extra, note: "n" }));
/** A binder that binds the steps it is given: the files of each test, and one report line each. */
const binds = (tests: Record<string, string>): Step[] => [
  edit("held-out/setup.sh", SETUP),
  edit("held-out/run.sh", RUN),
  ...Object.entries(tests).map(([id, look]) => edit(`held-out/${id}.check.sh`, checkScript(look))),
  ...Object.keys(tests).map((id) => report(id, "bound")),
  result(0.2),
];
/** A binder that cannot bind a step, and says what capability is lacking and who builds it. */
const lacks = (id: string, owner?: string): Step[] => [
  report(id, "unbound", owner ? { capability: "the operation that starts a build pass", owner } : {}),
  result(0.2),
];
const exists = (file: string) => `test -f ${file}`;

let failure: unknown;
try {
  if (scenario === "50.1") {
    // The step author writes three steps from the card `login` at its first version. While the first pass runs, the person amends the card.
    const OLD = ["the file old1.txt exists", "the file old2.txt exists", "the file old3.txt exists"];
    const NEW1 = "the file done.txt exists";
    const NEW2 = "the file never.txt exists";
    play({
      builder: [[hold("p1"), ...ok({ "done.txt": "x\n" })], ok({ "two.txt": "2\n" }), ok({ "three.txt": "3\n" })],
      author: [
        authorSays(...OLD),
        [say(`### s1\n${block(NEW1)}\n\n### s2\n${block(NEW2)}\n\n### s3\nDROP\n`), result(0.1)],
      ],
      binder: [binds({ s1: exists("done.txt"), s2: exists("never.txt") }), binds({ s1: "true", s2: "true" })],
    });
    await project([["Add export", ""]]);
    const started = await werk(["run", "login"]);
    check(started.code === 0, `werk run login: ${started.err}${started.out}`);
    await until(() => marked("p1").length === 1, "the builder of pass 1 to run");
    const file = join(heldFolder("login-01"), "steps.json");
    await until(() => existsSync(file), "the step author's steps");
    check(JSON.parse(readFileSync(file, "utf8")).steps.length === 3, "the author wrote three steps");
    // The card now has a newer version.
    await must(["propose", "login", "--title", "Sign in with a single tap", "--actor", "you"]);
    await must(["accept", "login", "--actor", "you"]);
    release("p1");
    const event = await until(() => heldEvents("login/01")[0], "the held-out step of pass 1");
    await werk(["run", "login", "--stop"]);

    const authors = launches("step-author");
    check(authors.length === 2, `the step author ran ${authors.length} times, not twice`);
    const again = prompts("step-author")[1] ?? "";
    check(again.includes("Steps to rewrite"), `the second author prompt is no rewrite request: ${again.slice(0, 200)}`);
    for (const old of OLD) check(again.includes(old), `the rewrite request lacks the old step: ${old}`);
    const binder = prompts("binder");
    check(binder.length >= 1, "no binder ran");
    const firstBinder = binder[0] as string;
    check(firstBinder.includes(NEW1) && firstBinder.includes(NEW2), "the binder was not given the rewritten steps");
    for (const old of OLD) check(!firstBinder.includes(old), `the binder was given the old step ${old}`);
    check(new Date(authors[1]?.at).getTime() <= new Date(launches("binder")[0]?.at).getTime(), "the rewrite came after the binder started");
    const kept = JSON.parse(readFileSync(file, "utf8")) as { steps: { id: string; text: string }[]; versions: Record<string, Record<string, number>> };
    check(kept.steps.map((s) => s.id).join() === "s1,s2", `the kept steps are ${JSON.stringify(kept.steps.map((s) => s.id))}`);
    check(kept.steps[0]?.text.includes(NEW1) && kept.steps[1]?.text.includes(NEW2), "the kept steps are not the rewritten ones");
    // The rewritten steps run and end on their own result; the dropped step does not run and is not red.
    const lines = event.lines as Record<string, any>[];
    check(JSON.stringify(rows(lines)) === JSON.stringify([["s1", "green"], ["s2", "red"]]), `held-out lines of pass 1: ${JSON.stringify(lines)}`);
    check(!lines.some((l) => l.step === "s3"), "the dropped step shows in the held-out lines");
    const pipeline = await steps();
    check(!pipeline.some((s) => String(s.id).includes("s3")), `a step of the dropped step ran: ${pipeline.filter((s) => String(s.id).includes("s3")).map((s) => s.id)}`);
    check(!JSON.stringify(boardEvents().filter((e) => e.type.startsWith("board:held"))).includes("old"), "an old step text reached the board");
  } else if (scenario === "50.2") {
    const WHAT = "the file ui.txt shows the rename control";
    play({
      builder: [ok({ "ui.txt": "button: icon pencil\n" }), ok({ "two.txt": "2\n" }), ok({ "three.txt": "3\n" })],
      author: [authorSays(WHAT)],
      // The first test clicks the button by its old label. The second is written from the step text alone, after the card made the button an icon.
      binder: [
        binds({ s1: 'grep -q "label Rename" ui.txt || { echo "no Rename button"; exit 1; }' }),
        binds({ s1: 'grep -q "icon pencil" ui.txt' }),
        binds({ s1: "echo third; exit 1" }),
      ],
    });
    await project([["Add export", ""]]);
    const ran = await werk(["run", "login", "--wait"]);
    check(ran.code === 0, `werk run login --wait: ${ran.err}${ran.out}`);
    const t = await ticket("login/01");
    const pass1 = heldEvents("login/01").find((e) => e.pass === 1);
    check(rows(pass1?.lines).join() === "s1,red", `pass 1 held-out lines: ${JSON.stringify(pass1?.lines)}`);
    const pass2 = heldEvents("login/01").find((e) => e.pass === 2);
    check(rows(pass2?.lines).join() === "s1,green", `pass 2 held-out lines: ${JSON.stringify(pass2?.lines)}`);
    check(t.column === "done" && t.passes === 2, `the ticket: ${JSON.stringify({ column: t.column, passes: t.passes })}`);
    check(rows(t.held).join() === "s1,green", `the step counts green: ${JSON.stringify(t.held)}`);
    const binder = launches("binder");
    check(binder.length === 2, `the step was bound ${binder.length} times, not twice`);
    const second = prompts("binder")[1] ?? "";
    check(second.includes("write the test from the step text alone"), "the second binding was not made from the step text alone");
    check(!second.includes("no Rename button") && !second.includes("label Rename"), "the second binder saw the kept test or its output");
    const keptTest = readFileSync(join(heldFolder("login-01"), "tests", "s1.check.sh"), "utf8");
    check(keptTest.includes("icon pencil") && !keptTest.includes("Rename"), `the new test did not replace the kept one: ${keptTest}`);
    check(rows(t.heldFinal).join() === "s1,green", `the final run: ${JSON.stringify(t.heldFinal)}`);
  } else if (scenario === "50.3" || scenario === "50.5") {
    // Ticket 1 has a kept test that ticket 2 breaks. Ticket 3's step is never bound: its binder has no answer in the build and none in the final run.
    const ONE = "the file one.txt holds the number 1";
    const TWO = "the file two.txt exists";
    const THREE = "the file three.txt exists";
    play({
      builder: [ok({ "one.txt": "1\n" }), ok({ "one.txt": "2\n", "two.txt": "2\n" }), ok({ "three.txt": "3\n" })],
      author: [authorSays(ONE), authorSays(TWO), authorSays(THREE)],
      binder: [
        binds({ s1: 'grep -qx 1 one.txt || { echo "one.txt changed"; exit 1; }' }),
        binds({ s1: exists("two.txt") }),
        lacks("s1"),
        // The final run: ticket 1's kept test failed, so its step is bound once more, and the new test fails too.
        binds({ s1: 'echo "one.txt still changed"; exit 1' }),
        // Ticket 3's step has no test yet, and the binder cannot bind it.
        lacks("s1"),
        binds({ s1: "echo sixth; exit 1" }),
        binds({ s1: "echo seventh; exit 1" }),
      ],
    });
    await project([["Add one", ""], ["Add two", "1"], ["Add three", "2"]]);
    const ran = await werk(["run", "login", "--wait"]);
    check(ran.code === 0, `werk run login --wait: ${ran.err}${ran.out}`);
    const b = await board();
    const one = b.tickets.find((t) => t.id === "login/01") as Record<string, any>;
    const three = b.tickets.find((t) => t.id === "login/03") as Record<string, any>;
    check(b.tickets.every((t) => t.column === "done"), `the tickets are not all merged: ${b.tickets.map((t) => `${t.id} ${t.column}`)}`);
    const binderPrompts = prompts("binder");
    if (scenario === "50.3") {
      const final = one.heldFinal as Record<string, any>[] | undefined;
      const s1 = final?.find((l) => l.step === "s1");
      check(s1?.result === "red", `the step counts red in the final run: ${JSON.stringify(final)}`);
      check(String(s1?.note).includes("one.txt changed"), `the record lacks the output of the kept test: ${s1?.note}`);
      check(String(s1?.note).includes("one.txt still changed"), `the record lacks the output of the new test: ${s1?.note}`);
      const again = binderPrompts.filter((p) => p.includes(stepText(ONE)) && p.includes("write the test from the step text alone"));
      check(again.length === 1, `the step was bound again ${again.length} times`);
      check(!again[0]?.includes("one.txt changed"), "the new binder saw the output of the kept test");
      check(launches("binder").length === 5, `the run started ${launches("binder").length} binder sessions, not 5`);
      check(binderPrompts.filter((p) => p.includes(stepText(ONE))).length === 2, "the step was bound a third time");
    } else {
      check(rows(one.heldFinal).join() === "s1,red", `ticket 1 in the final run: ${JSON.stringify(one.heldFinal)}`);
      check(rows(three.heldFinal).join() === "s1,not-run", `ticket 3 in the final run: ${JSON.stringify(three.heldFinal)}`);
      // The final run binds only the steps that have no test yet: ticket 3's step. Ticket 2's step has a kept test and gets no binder.
      check(!binderPrompts.some((p, i) => i >= 3 && p.includes(stepText(TWO))), "the final run bound a step that has a test");
      const digest = String(b.runs[0]?.digest ?? "");
      const lines = digest.split("\n");
      const redLine = lines.findIndex((l) => l.includes("login/01 s1") && /red/.test(l) && /final/.test(l));
      const notRunLine = lines.findIndex((l) => l.includes("login/03 s1") && /not run/.test(l) && /final/.test(l));
      check(redLine >= 0, `the digest lacks the red step of the final run:\n${digest}`);
      check(notRunLine >= 0, `the digest lacks the not-run step of the final run:\n${digest}`);
      check(redLine !== notRunLine, "the red step and the not-run step share one line");
      check(b.tickets.length === 3, `the final run filed a ticket: ${b.tickets.map((t) => t.id)}`);
      check(b.runs[0]?.gate === "open", `G2 is ${b.runs[0]?.gate}, not open`);
      const listing = await must(["ticket", "list"]);
      check(!/login\/04/.test(listing), `a fourth ticket is listed: ${listing}`);
      const gate = await must(["gate", String(b.runs[0]?.id)]);
      check(/open/.test(gate), `werk gate: ${gate}`);
    }
  } else if (scenario === "50.4") {
    // Ticket 1's step needs what ticket 2 builds. Ticket 3's step needs what ticket 3 itself was to build.
    const STEP1 = "a person starts a build pass on a ticket";
    const STEP3 = "a person lists the passes of a ticket";
    play({
      builder: [ok({ "one.txt": "1\n" }), ok({ "two.txt": "2\n" }), ok({ "three.txt": "3\n" }), ok({ "three-b.txt": "3\n" })],
      author: [authorSays(STEP1), authorSays("the file two.txt exists"), authorSays(STEP3)],
      binder: [
        lacks("s1", "login/02"),
        binds({ s1: exists("two.txt") }),
        lacks("s1", "self"),
        lacks("s1", "self"),
        // The final run binds ticket 1's step through the merged operation.
        binds({ s1: exists("two.txt") }),
      ],
    });
    await project([["Add one", ""], ["Add two", "1"], ["Add three", "2"]]);
    const ran = await werk(["run", "login", "--wait"]);
    check(ran.code === 0, `werk run login --wait: ${ran.err}${ran.out}`);
    const b = await board();
    const one = b.tickets.find((t) => t.id === "login/01") as Record<string, any>;
    check(prompts("binder")[0]?.includes("- login/02:"), "the binder was not told that ticket login/02 is not merged");
    check(one.column === "done" && one.passes === 1, `ticket 1: ${JSON.stringify({ column: one.column, passes: one.passes })}`);
    const pass1 = heldEvents("login/01")[0];
    check(rows(pass1?.lines).join() === "s1,not-run", `ticket 1 held-out lines: ${JSON.stringify(pass1?.lines)}`);
    check(String(pass1?.lines[0]?.note).includes("login/02"), `the note does not name ticket 2: ${pass1?.lines[0]?.note}`);
    check(passEnds("login/01").every((e) => e.result === "green"), `a pass of ticket 1 failed: ${JSON.stringify(passEnds("login/01"))}`);
    const three = heldEvents("login/03")[0];
    check(rows(three?.lines).join() === "s1,red", `ticket 3 held-out lines: ${JSON.stringify(three?.lines)}`);
    check(passEnds("login/03")[0]?.result === "red", `pass 1 of ticket 3: ${JSON.stringify(passEnds("login/03")[0])}`);
    await badges(one, b.tickets.find((t) => t.id === "login/03") as Record<string, any>);
  } else throw new Error(`unknown scenario ${scenario}`);
  console.log(`ok ${scenario}`);
} catch (e) {
  failure = e;
  if (process.env.HD50_DEBUG) {
    for (const ev of boardEvents()) console.log(JSON.stringify(ev));
    console.log(serverLog);
    console.log(`werk run --wait said:\n${lastWait}`);
  }
} finally {
  try {
    const lock = JSON.parse(readFileSync(join(proj, ".werk", "core.json"), "utf8")) as { pid?: number };
    if (lock.pid) process.kill(lock.pid, "SIGTERM");
  } catch {}
  server?.kill();
  await Bun.sleep(300);
  if (process.env.HD50_KEEP) console.log(`kept ${work}`);
  else rmSync(work, { recursive: true, force: true });
}
if (failure) {
  console.log((failure as Error).message ?? String(failure));
  process.exit(1);
}
process.exit(0);

/**
 * The board shows the not-run step of ticket 1 with a grey badge, apart from the red badge of ticket 3's step.
 * The client is built into a scratch folder (the checkout's node_modules can lack the client's packages), then the project is served with it.
 */
async function badges(notRun: Record<string, any>, red: Record<string, any>): Promise<void> {
  const { chromium } = await import("@playwright/test");
  const dist = join(work, "dist");
  const built = Bun.spawnSync([`${root}/node_modules/.bin/vite`, "build", "--config", "hd50_vite.config.ts"], {
    cwd: `${root}/.werk-heldout`,
    env: { ...env, WERK_HELDOUT_DIST: dist },
    stdout: "pipe",
    stderr: "pipe",
  });
  check(built.exitCode === 0, `the client did not build: ${built.stdout}${built.stderr}`);
  try {
    const lock = JSON.parse(readFileSync(join(proj, ".werk", "core.json"), "utf8")) as { pid?: number };
    if (lock.pid) process.kill(lock.pid, "SIGTERM");
  } catch {}
  server?.kill();
  await Bun.sleep(1500);
  const ui = Bun.spawn([process.execPath, `${root}/.werk-heldout/k30_core.ts`, proj, dist], { cwd: proj, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    const reader = (ui.stdout as ReadableStream<Uint8Array>).getReader();
    const dec = new TextDecoder();
    let seen = "";
    while (!/at (http:\/\/\S+)/.test(seen)) {
      const { value, done } = await reader.read();
      if (done) throw new Error(`FAIL: the server did not start: ${seen}`);
      seen += dec.decode(value, { stream: true });
    }
    const url = /at (http:\/\/\S+)/.exec(seen)?.[1] as string;
    browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const look = async (id: string, word: RegExp) => {
      await page.goto(`${url}/board/${id}`);
      const drawer = page.locator(`[data-drawer="${id}"]`);
      await drawer.waitFor({ timeout: 15000 });
      const text = await drawer.innerText();
      const badge = page.locator("*", { hasText: word }).filter({ has: page.locator("xpath=self::*[not(*)]") }).last();
      check((await badge.count()) > 0, `the drawer of ${id} or the board shows no ${word} badge for its held-out step. The drawer says: ${text.replace(/\s+/g, " ").slice(0, 500)}`);
      return badge;
    };
    const grey = await look(notRun.id, /^\s*not[- ]run\s*$/i);
    const rgb = (await grey.evaluate((e) => getComputedStyle(e).color)).match(/[\d.]+/g)!.map(Number) as [number, number, number];
    check(Math.max(...rgb) - Math.min(...rgb) <= 24, `the not-run badge is not grey: rgb(${rgb})`);
    const redBadge = await look(red.id, /^\s*red\s*$/i);
    const rgb2 = (await redBadge.evaluate((e) => getComputedStyle(e).color)).match(/[\d.]+/g)!.map(Number) as [number, number, number];
    check(rgb2.join() !== rgb.join(), "the red badge looks like the not-run badge");
  } finally {
    await browser?.close();
    ui.kill();
  }
}
