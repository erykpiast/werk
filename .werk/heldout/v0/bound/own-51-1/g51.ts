// v0/51 steps: the arbiter, the dispute ruling and the cause record of a failed pass.
// Each scenario runs this checkout's own server on a copy of the base project, with a scripted fake agent for every role.
// Usage: bun g51.ts <scenario>   (WERK_BASE is the base project; WERK_ROOT is the checkout.)
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

const root = process.env.WERK_ROOT as string;
const base = process.env.WERK_BASE as string;
if (!root || !base) throw new Error("WERK_ROOT and WERK_BASE must be set");
const cli = `${root}/core/program/src/cli.ts`;
const scenario = process.argv[2] as string;
const { call } = (await import(`${root}/core/program/src/wire-client.ts`)) as { call: (url: string, op: string, input: unknown) => Promise<any> };

const work = realpathSync(mkdtempSync(join(tmpdir(), "g51-")));
const proj = join(work, "proj");
cpSync(base, proj, { recursive: true });
const scriptPath = join(work, "script.json");

const first = Number(process.env.WERK_PORT_FIRST);
const last = Number(process.env.WERK_PORT_LAST);
if (!Number.isInteger(first) || !Number.isInteger(last)) throw new Error("WERK_PORT_FIRST and WERK_PORT_LAST must be set");

type Step = Record<string, unknown>;
const result = (usd = 0.25): Step => ({ event: { type: "result", subtype: "success", is_error: false, total_cost_usd: usd, duration_ms: 10 } });
const edit = (path: string, content: string): Step => ({ edit: { path, content } });
const say = (text: string): Step => ({ event: { type: "assistant", message: { id: "m1", content: [{ type: "text", text }] } } });
const ok = (files: Record<string, string>): Step[] => [...Object.entries(files).map(([p, c]) => edit(p, c)), result()];
const verdict = (item: string, score: number, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ item, score, gap: score < 3 ? "a gap" : "", ...extra });
const grade = (...lines: string[]): Step[] => [say(lines.join("\n")), result(0.1)];
const quiet = (): Step[][] => Array.from({ length: 30 }, () => [say("Nothing to report."), result(0.1)]);
const PASS_ALL = [verdict("criterion-1", 5), verdict("card:list", 5), verdict("scope", 5)];
/** A builder call that names the cause of the last failure; it names the real map, because a builder's own `werk` works on a scratch map. */
const cause = (flags: string): Step => ({ run: `WERK_REAL_MAP=1 werk ticket cause list/01 ${flags}` });

function play(roles: Record<string, Step[][]>): void {
  const out: Record<string, { replies: Step[][] }> = {
    reviewer: { replies: quiet() },
    "visual-judge": { replies: quiet() },
  };
  for (const [role, replies] of Object.entries(roles)) out[role] = { replies };
  writeFileSync(scriptPath, JSON.stringify({ roles: out }));
}

const env: Record<string, string> = {
  ...(process.env as Record<string, string>),
  BUN_OPTIONS: `--tsconfig-override=${root}/.werk-heldout/m25_tsconfig.json`,
  PATH: [`${root}/testing/fake-agent/bin`, ...(process.env.PATH ?? "").split(delimiter)].join(delimiter),
  WERK_FAKE_SCRIPT: scriptPath,
  WERK_MACHINE_LOAD: "0",
  WERK_TREE_PORT_FIRST: String(first),
  WERK_TREE_PORT_LAST: String(last),
  WERK_TREE_PORT_SIZE: "10",
  WERK_TREE_PORTS_DIR: join(work, "ports"),
};
delete env.WERK_SESSION;

const git = (cwd: string, ...args: string[]) =>
  Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, stdout: "pipe", stderr: "pipe" }).stdout.toString().trim();

async function werk(args: string[]) {
  const p = Bun.spawn([process.execPath, cli, ...args], { cwd: proj, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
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

const CARD_TITLE = "The list is shown in one column";
/** A ticket that cites the card `list`, with one acceptance criterion for each text of `criteria`. */
const ticketText = (title: string, criteria: string[] = [`${title} works.`]) =>
  `title: ${title}\ncites: list\nblocked_by: \nstories: 1\ntouches: ${title.toLowerCase().replaceAll(" ", "-")}\n\n## What to build\n\nBuild ${title}.\n\n## Acceptance criteria\n\n${criteria.map((c) => `- [ ] ${c}`).join("\n")}\n\n## Checks\n\n- \`make test\`\n`;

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
    for (;;) if ((await reader.read()).done) return;
  })();
  void new Response(server.stderr as ReadableStream).text();
}
const coreUrl = (): string => `http://127.0.0.1:${(JSON.parse(readFileSync(join(proj, ".werk", "core.json"), "utf8")) as { port: number }).port}`;

/** A decided card `list`, the tickets (file name to text), a target repository whose `make test` runs `test`, and the tickets placed. */
async function project(tickets: Record<string, string>, test = "true"): Promise<void> {
  await serve();
  await must(["add", "list", "--title", CARD_TITLE, "--why", "People read the list top to bottom.", "--parent", "what", "--who", "you", "--unchallenged", "no other layout was weighed", "--actor", "you"]);
  await must(["accept", "list", "--actor", "you"]);
  await must(["kill", "list", "--form", "revisit", "--actor", "you"]);
  await must(["status", "list", "decided", "--actor", "you"]);
  const plan = join(proj, ".werk", "plan", "list");
  mkdirSync(join(plan, "tickets"), { recursive: true });
  for (const [name, text] of Object.entries(tickets)) writeFileSync(join(plan, "tickets", name), text);
  writeFileSync(join(plan, "spec.md"), "## User stories\n\n1. As a person, I want it.\n");
  const dir = join(work, "target");
  mkdirSync(dir);
  git(dir, "init", "-q", "-b", "main");
  writeFileSync(join(dir, "Makefile"), `test:\n\t@${test}\n`);
  writeFileSync(join(dir, "README"), "target\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "start");
  await must(["target", dir]);
  await must(["ticket", "place", "list"]);
}

interface Ev {
  type: string;
  [k: string]: any;
}
const jsonl = (f: string): Ev[] => (existsSync(f) ? readFileSync(f, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l) as Ev) : []);
const boardEvents = (): Ev[] => jsonl(join(proj, ".werk", "board.jsonl"));
const mapEvents = (): Ev[] => jsonl(join(proj, ".werk", "log.jsonl"));
const board = async () => (await call(coreUrl(), "board.list", {})) as { tickets: Record<string, any>[]; decisions: Record<string, any>[]; runs: Record<string, any>[] };
const ticket = async (id: string) => (await board()).tickets.find((t) => t.id === id) as Record<string, any>;
const records = (): Record<string, any>[] => jsonl(`${scriptPath}.launches.jsonl`);
const prompts = (role: string): string[] => records().filter((r) => r.kind === "message" && r.role === role).map((r) => String(r.text ?? ""));
const launches = (role: string) => records().filter((r) => r.kind === "launch" && r.role === role);

/** Runs the build of the subtree to its end and returns the digest it prints. */
async function runAll(): Promise<string> {
  const r = await werk(["run", "list", "--wait"]);
  check(r.code === 0, `werk run list --wait exit ${r.code}: ${r.err}${r.out}`);
  return r.out;
}

const needsDecision = (gap: string) => grade(verdict("criterion-1", 5), verdict("card:list", 2, { gap, decision: true }), verdict("scope", 5));
const decisionLine = JSON.stringify({
  item: "card:list",
  question: "Sort the list by what?",
  options: [
    { label: "By name", why: "recommended by the grader" },
    { label: "By date", why: "a person must set the date" },
  ],
  chosen: "By name",
  rule: "The list is sorted by name.",
  why: "The grader recommends it and no card forbids it.",
  review: "A person wants the newest first",
  card: "list",
  basis: [],
});
const DIGEST_START = (gap: number, dispute: number) => `arbiter: ${gap + dispute} starts (gap ${gap}, dispute ${dispute})`;

let failure: unknown;
try {
  if (scenario === "51.1") {
    play({
      builder: [ok({ "a.txt": "1\n" }), ok({ "b.txt": "2\n" })],
      grader: [needsDecision("The sort order is open: by name (recommended) or by date."), grade(...PASS_ALL)],
      arbiter: [[say(decisionLine), result(0.1)]],
    });
    await project({ "01-sort-the-list.md": ticketText("Sort the list") });
    const digest = await runAll();
    check(prompts("arbiter").length === 1, `the arbiter started ${prompts("arbiter").length} times, not once before the next pass`);
    check(prompts("arbiter")[0]!.includes("(recommended) or by date"), "the arbiter was not given the gap with the recommended option");
    check(prompts("arbiter")[0]!.includes("recommended"), "the arbiter prompt does not tell it to take the recommended option");
    const b = await board();
    check(b.decisions.length === 1, `the run lists ${b.decisions.length} decisions, not 1: ${JSON.stringify(b.decisions)}`);
    const d = b.decisions[0] as Record<string, any>;
    check(d.rule === "The list is sorted by name." && d.chosen === 0, `the decision of the run is not the recommended option: ${JSON.stringify(d)}`);
    const t = await ticket("list/01");
    check(t.column === "done" && t.passes === 2, `the ticket after the run: ${JSON.stringify(t)}`);
    check(t.spent === 0 && t.free === 1, `the failed pass counted against the retry cap: spent ${t.spent}, free ${t.free}`);
    const builder = prompts("builder");
    check(builder[1]!.includes("The list is sorted by name."), "the next pass does not build on the pick");
    check(builder[1]!.includes("The arbiter ruled before this pass"), "the next pass is not told that the arbiter ruled");
    check(digest.includes(DIGEST_START(1, 0)), `the digest does not show "${DIGEST_START(1, 0)}":\n${digest}`);
  } else if (scenario === "51.2") {
    const dispute = `--cause false-finding --reason "the empty-list test exists" --line "criterion-1 — the test is in the export tests"`;
    const failBoth = () => grade(verdict("criterion-1", 2, { gap: "No test for an empty list" }), verdict("criterion-2", 2, { gap: "No test for a bad row" }), verdict("card:list", 5), verdict("scope", 5));
    const failSecond = () => grade(verdict("criterion-1", 2, { gap: "No test for an empty list" }), verdict("criterion-2", 5), verdict("card:list", 5), verdict("scope", 5));
    play({
      builder: [ok({ "a.txt": "1\n" }), [cause(dispute), ...ok({ "b.txt": "2\n" })], ok({ "c.txt": "3\n" })],
      // Pass 1 fails L1 and L2. Pass 2 fails them again. Pass 3 closes L2, and the grader holds L1 a third time.
      grader: [failBoth(), failBoth(), failSecond()],
      arbiter: [[say('{"item": "criterion-1", "ruling": "waived", "reason": "The test is in the export tests."}'), result(0.1)]],
    });
    await project({ "01-export-orders.md": ticketText("Export orders", ["Orders export with an empty list.", "Orders export with a bad row."]) });
    const cardsBefore = mapEvents().filter((e) => e.type === "map:node-added").length;
    const digest = await runAll();
    const arbiter = prompts("arbiter");
    check(arbiter.length === 1, `the arbiter started ${arbiter.length} times, not once`);
    check(arbiter[0]!.includes("No test for an empty list"), "the arbiter was not given the grader finding");
    check(arbiter[0]!.includes("the test is in the export tests"), `the arbiter was not given the builder's reason:\n${arbiter[0]}`);
    check(arbiter[0]!.includes(CARD_TITLE), "the arbiter was not given the cards");
    const t = await ticket("list/01");
    check(Array.isArray(t.rulings) && t.rulings.length === 1 && t.rulings[0].item === "criterion-1" && t.rulings[0].ruling === "waived" && t.rulings[0].reason === "The test is in the export tests.", `the ruling on the board: ${JSON.stringify(t.rulings)}`);
    check(t.waived?.includes("criterion-1"), `L1 is not waived: ${JSON.stringify(t.waived)}`);
    const ends = boardEvents().filter((e) => e.type === "board:pass-ended" && e.id === "list/01");
    check(ends[1] && ends[1].result === "red", `pass 2 did not fail on L2 after the waive: ${JSON.stringify(ends)}`);
    check(t.column === "done" && t.passes === 3, `the ticket needs pass 3 to close L2, and a waived L1 fails it no more: ${JSON.stringify(t)}`);
    check(digest.includes("criterion-1: waived. The test is in the export tests."), `the ruling is not in the digest:\n${digest}`);
    check(digest.includes(DIGEST_START(0, 1)), `the digest does not show "${DIGEST_START(0, 1)}":\n${digest}`);
    check((await board()).decisions.length === 0, "the ruling is listed as a decision");
    check(mapEvents().filter((e) => e.type === "map:node-added").length === cardsBefore, "the ruling made a card on the map");
    check(!digest.includes("Cards the run proposed"), "the digest lists a card the run proposed");
  } else if (scenario === "51.3") {
    const bad = (n: number) => ok({ [`bad${n}.txt`]: `${n}\n` });
    play({
      builder: [
        bad(1),
        [cause('--cause check-infrastructure --reason "the check crashed"'), cause('--cause test-is-wrong --reason "the test asks for the wrong file"'), ...ok({ "bad2.txt": "2\n" })],
        bad(3),
        ok({ "good.txt": "4\n" }),
      ],
      grader: Array.from({ length: 6 }, () => grade(...PASS_ALL)),
    });
    await project({ "01-sort-the-list.md": ticketText("Sort the list") }, 'test -f good.txt || { echo "good.txt is missing"; exit 1; }');
    const digest = await runAll();
    const calls = records().filter((r) => r.kind === "run");
    check(calls.length === 2, `the builder made ${calls.length} cause calls, not 2`);
    check(calls[0]!.code !== 0 && String(calls[0]!.text).includes("never names check-infrastructure"), `the record of check infrastructure was not refused: ${JSON.stringify(calls[0])}`);
    const named = boardEvents().filter((e) => e.type === "board:cause-named");
    check(named.length === 1 && named[0]!.cause === "test-is-wrong", `the board holds these cause events: ${JSON.stringify(named)}`);
    check(!named.some((e) => e.cause === "check-infrastructure"), "the board holds a cause event of check infrastructure");
    check(calls[1]!.code === 0, `a permitted cause was refused: ${JSON.stringify(calls[1])}`);
    check(named[0]!.reason === "the test asks for the wrong file", `the reason was not kept: ${JSON.stringify(named[0])}`);
    const ends = boardEvents().filter((e) => e.type === "board:pass-ended" && e.id === "list/01");
    check(ends.length >= 3 && ends[0]!.result === "red", `pass 1 did not fail: ${JSON.stringify(ends)}`);
    check(ends[0]!.class === "code", `the failed pass 1 has the class ${ends[0]!.class}, not code (builder error): ${JSON.stringify(ends[0])}`);
    // Pass 3 records nothing: no dispute and no decision pass follow.
    check(launches("arbiter").length === 0, "an arbiter started for a builder that recorded nothing");
    check(!prompts("builder")[3]!.includes("decision pass"), "the pass after a pass with no record is a decision pass");
    check(digest.includes("arbiter: 0 starts (gap 0, dispute 0)"), `the digest does not show no arbiter start:\n${digest}`);
  } else if (scenario === "51.4") {
    const gap = '--cause spec-gap --reason "no cited card gives a count" --question "How many times does a payment retry?"';
    const failOne = () => grade(verdict("criterion-1", 2, { gap: "it is not met" }), verdict("card:list", 5), verdict("scope", 5));
    const decide = `WERK_REAL_MAP=1 werk decide list/01 --question "How many times does a payment retry?" --option "Three — enough" --option "Five — a stuck ticket burns twice the passes" --chosen Three --rule "A payment is retried three times." --why "Three is enough." --review "A payment needs more than three tries" --card list`;
    play({
      builder: [ok({ "a.txt": "1\n" }), [cause(gap), ...ok({ "b.txt": "2\n" })], [{ run: 'werk search "retry" "payment"' }, { run: decide }, ...ok({ "c.txt": "3\n" })]],
      grader: [failOne(), failOne(), grade(...PASS_ALL, verdict("record", 2, { gap: "The count of retries is chosen and no card gives it." }))],
    });
    await project({ "01-retry-a-failed-payment.md": ticketText("Retry a failed payment") });
    const digest = await runAll();
    const builder = prompts("builder");
    check(builder.length === 3, `${builder.length} builder passes, not 3`);
    check(!builder[1]!.includes("decision pass"), "pass 2, after a failure with no record, is a decision pass");
    check(builder[2]!.includes("This pass is a decision pass"), "the pass after the spec gap is not a decision pass");
    check(builder[2]!.includes("How many times does a payment retry?"), "the decision pass does not show the question");
    check(builder[2]!.includes(`- #list — ${CARD_TITLE}`), "the decision pass is not given the id and title of every decided card");
    check(/Search the map for the terms of the question/.test(builder[2]!), "the decision pass does not tell the builder to search the map");
    const calls = records().filter((r) => r.kind === "run");
    const search = calls.find((r) => r.launch === 3 && /no cards match|#list/.test(String(r.text)));
    check(search !== undefined && search.code === 0, `the builder's map search: ${JSON.stringify(calls)}`);
    const b = await board();
    check(b.decisions.length === 1 && b.decisions[0]!.rule === "A payment is retried three times.", `the decisions of the run: ${JSON.stringify(b.decisions)}`);
    const t = await ticket("list/01");
    check(t.column === "done" && t.passes === 3, `the ticket after the run: ${JSON.stringify(t)}`);
    check(Array.isArray(t.advice) && t.advice.length === 1 && t.advice[0].gap.includes("no card gives it"), `the advice on the board: ${JSON.stringify(t.advice)}`);
    check(t.advice[0].pass === 3, `the advice is not of pass 3: ${JSON.stringify(t.advice)}`);
    check(digest.includes("Choices that no card or decision gives (advice)") && digest.includes("The count of retries is chosen and no card gives it."), `the advice is not in the digest:\n${digest}`);
    check(launches("arbiter").length === 0, "an arbiter started");
    check(digest.includes(DIGEST_START(0, 0)), `the digest does not show "${DIGEST_START(0, 0)}":\n${digest}`);
  } else if (scenario === "51.5") {
    const secret = "Which account pays for the mail? Every option needs a secret that does not exist.";
    const blocked = JSON.stringify({ item: "card:list", blocked: true, question: "Which account pays for the mail?", why: "every option needs a secret that does not exist", options: ["The team account", "A new account"] });
    // Two tickets that touch different files. The build of ticket 01 ends first, so its grade is the first grade and holds the gap.
    const slow = (file: string): Step[] => [
      { run: 'case "$(git branch --show-current)" in *01*) ;; *) sleep 2 ;; esac' },
      edit(file, "1\n"),
      result(),
    ];
    play({
      builder: [slow("a.txt"), slow("b.txt")],
      grader: [needsDecision(secret), grade(...PASS_ALL)],
      arbiter: [[say(blocked), result(0.1)]],
    });
    await project({ "01-send-the-mail.md": ticketText("Send the mail"), "02-sort-the-list.md": ticketText("Sort the list") });
    const digest = await runAll();
    const arb = prompts("arbiter");
    check(arb.length === 1, `the arbiter started ${arb.length} times, not once`);
    check(arb[0]!.includes("Build Send the mail.") && arb[0]!.includes(CARD_TITLE) && arb[0]!.includes("Every option needs a secret"), `the arbiter was not given the question, the ticket and its cards:\n${arb[0]}`);
    const one = await ticket("list/01");
    const two = await ticket("list/02");
    check(one.column === "blocked" && one.question === "Which account pays for the mail?", `the ticket of the question: ${JSON.stringify(one)}`);
    check(String(one.reason).startsWith("stuck"), `the ticket is not parked: ${JSON.stringify(one)}`);
    check(two.column === "done", `the run did not go on with the ticket that does not need it: ${JSON.stringify(two)}`);
    check((await board()).decisions.length === 0, "the arbiter picked an option");
    const q = digest.indexOf("## Questions only a person can answer");
    const parked = digest.indexOf("## Parked tickets");
    check(q >= 0 && digest.includes("Which account pays for the mail?"), `the digest does not list the question:\n${digest}`);
    check(q === digest.indexOf("\n## ") + 1, `the question is not the first section of the digest:\n${digest}`);
    check(parked > q, `the parked tickets do not come after the question:\n${digest}`);
    check(digest.includes(DIGEST_START(1, 0)), `the digest does not count the start under gap, "${DIGEST_START(1, 0)}":\n${digest}`);
  } else throw new Error(`no scenario ${scenario}`);
} catch (e) {
  failure = e;
}
try {
  await werk(["run", "list", "--stop"]);
} catch {}
server?.kill("SIGTERM");
try {
  const core = JSON.parse(readFileSync(join(proj, ".werk", "core.json"), "utf8")) as { pid?: number };
  if (core.pid) process.kill(core.pid, "SIGTERM");
} catch {}
await Bun.sleep(300);
rmSync(work, { recursive: true, force: true });
if (failure) {
  console.log((failure as Error).message ?? String(failure));
  process.exit(1);
}
console.log("ok");
process.exit(0);
