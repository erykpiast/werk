// v0/50 held-out steps: a build with a step author and a binder, both played by the fake agent, in a copy of the base project.
// Usage: bun ho50.ts <scenario>   (WERK_BASE is the base project, WERK_ROOT is the checkout)
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { chromium } from "@playwright/test";
import { readRecords } from "@werk/fake-agent";
import { cardVersions } from "@werk/tickets";

const root = process.env.WERK_ROOT as string;
const base = process.env.WERK_BASE as string;
if (!root || !base) throw new Error("WERK_ROOT and WERK_BASE must be set");
const cli = `${root}/core/program/src/cli.ts`;
const here = `${root}/.werk-heldout`;
const scenario = process.argv[2] as string;

const work = realpathSync(mkdtempSync(join(tmpdir(), "ho50-")));
const proj = join(work, "proj");
cpSync(base, proj, { recursive: true });
rmSync(join(proj, ".werk", "core.json"), { force: true });
const scriptPath = join(work, "script.json");
const ports = join(work, "ports");
const env: Record<string, string> = {
  ...(process.env as Record<string, string>),
  BUN_OPTIONS: `--tsconfig-override=${here}/m25_tsconfig.json`,
  PATH: [`${root}/testing/fake-agent/bin`, ...(process.env.PATH ?? "").split(delimiter)].join(delimiter),
  WERK_FAKE_SCRIPT: scriptPath,
  WERK_TREE_PORT_FIRST: process.env.WERK_PORT_FIRST ?? "41000",
  WERK_TREE_PORT_LAST: process.env.WERK_PORT_LAST ?? "41099",
  WERK_TREE_PORT_SIZE: "10",
  WERK_TREE_PORTS_DIR: ports,
  WERK_MACHINE_LOAD: "0",
  PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH ?? `${process.env.HOME}/Library/Caches/ms-playwright`,
};
delete env.WERK_SESSION;

type Step = Record<string, unknown>;
type Rec = Record<string, any>;
const result = (usd = 0.25): Step => ({ event: { type: "result", subtype: "success", is_error: false, total_cost_usd: usd, duration_ms: 10 } });
const say = (text: string): Step => ({ event: { type: "assistant", message: { id: "m1", content: [{ type: "text", text }] } } });
const edit = (path: string, content: string): Step => ({ edit: { path, content } });
const reply = (files: Record<string, string>): Step[] => [...Object.entries(files).map(([p, c]) => edit(p, c)), result()];
const quiet = (): Step[][] => Array.from({ length: 30 }, () => [say("Nothing to report."), result(0.1)]);
const verdict = (item: string) => JSON.stringify({ item, score: 5, gap: "" });
const passing = (): Step[][] => Array.from({ length: 30 }, () => [say([verdict("criterion-1"), verdict("card:app"), verdict("scope")].join("\n")), result(0.1)]);

function check(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`FAIL: ${msg}`);
}
async function werk(args: string[]) {
  const p = Bun.spawn([process.execPath, cli, ...args], { cwd: proj, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { out, err: err.replace(/^Internal error: directory mismatch.*\n/gm, ""), code };
}
async function ok(args: string[]) {
  const r = await werk(args);
  if (r.code !== 0) throw new Error(`FAIL: werk ${args.join(" ")} exit ${r.code}: ${r.err}${r.out}`);
  return r.out;
}

/** Plays the roles of the fake agent: one list of replies for each launch of a role. */
function play(roles: { builder: Step[][]; authors?: Step[][]; binders?: Step[][] }) {
  writeFileSync(
    scriptPath,
    JSON.stringify({
      roles: {
        builder: { replies: roles.builder },
        grader: { replies: passing() },
        reviewer: { replies: quiet() },
        "visual-judge": { replies: quiet() },
        ...(roles.authors ? { "step-author": { replies: roles.authors } } : {}),
        ...(roles.binders ? { binder: { replies: roles.binders } } : {}),
      },
    }),
  );
}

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
    const m = seen.match(/serving .* at (http:\/\/\S+)/);
    if (m) {
      url = (m[1] as string).replace(/\/$/, "");
      break;
    }
  }
  void (async () => {
    for (;;) if ((await reader.read()).done) return;
  })();
  void new Response(server.stderr as ReadableStream).text();
}
const board = async (): Promise<{ tickets: Rec[]; runs: Rec[] }> => {
  const { call } = await import(`${root}/core/program/src/wire-client.ts`);
  return (await call(url, "board.list", {})) as { tickets: Rec[]; runs: Rec[] };
};

/** The decided card `app` under `what`, by the command line. */
async function decideApp() {
  await ok(["add", "app", "--title", "Card app states a choice", "--why", "Why of app.", "--parent", "what", "--who", "me", "--unchallenged", "no other way was weighed", "--actor", "you"]);
  await ok(["accept", "app", "--actor", "you"]);
  await ok(["kill", "app", "--form", "revisit", "--actor", "you"]);
  await ok(["status", "app", "decided", "--actor", "you"]);
}

const ticketText = (title: string, blockedBy = "") =>
  `title: ${title}\ncites: app\nblocked_by: ${blockedBy}\nstories: 1\ntouches: ${title.toLowerCase().replaceAll(" ", "-")}\n\n## What to build\n\nBuild ${title}.\n\n## Acceptance criteria\n\n- [ ] ${title} works.\n\n## Checks\n\n- \`make test\`\n`;

const git = (cwd: string, ...args: string[]) =>
  Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, stdout: "pipe", stderr: "pipe" }).stdout.toString().trim();
let target = "";
/** A target repository on main whose `make test` passes, set as the target of the project, and the tickets placed from the plan folder of `app`. */
async function place(tickets: Record<string, string>) {
  target = join(work, "target");
  mkdirSync(target);
  git(target, "init", "-q", "-b", "main");
  writeFileSync(join(target, "Makefile"), "test:\n\t@true\n");
  writeFileSync(join(target, "README"), "target\n");
  git(target, "add", "-A");
  git(target, "commit", "-q", "-m", "start");
  const { planPaths } = await import(`${root}/core/program/src/mapfolder.ts`);
  const paths = planPaths(proj, "app");
  mkdirSync(paths.tickets, { recursive: true });
  for (const [name, text] of Object.entries(tickets)) writeFileSync(join(paths.tickets, name), text);
  writeFileSync(paths.spec, "## User stories\n\n1. As a person, I want it.\n");
  await ok(["target", target]);
  await ok(["ticket", "place", "app"]);
}

const launches = (role: string): Rec[] => readRecords(scriptPath).filter((r: Rec) => r.kind === "launch" && r.role === role);
const messages = (role: string): Rec[] => readRecords(scriptPath).filter((r: Rec) => r.kind === "message" && r.role === role);
const held = (t: Rec | undefined, key: "held" | "heldFinal" = "held") => ((t?.[key] ?? []) as Rec[]).map((h) => [h.step, h.result]);
const keptTests = () => join(proj, ".werk", "held-out");
const folderOf = (word: string) => join(keptTests(), word);

/** The files of a binder that binds s1: a setup script that makes a git repository base, a run script, and a test that copies the base and then runs `look` in the checkout. */
const bound = (look: string): Step[] => [
  edit("held-out/setup.sh", 'mkdir -p "$WERK_HELD_BASE/project"\ngit -C "$WERK_HELD_BASE/project" init -q\n'),
  edit("held-out/run.sh", 'sh "$(dirname "$0")/$1.check.sh"\n'),
  edit(
    "held-out/s1.check.sh",
    `work=$(mktemp -d)\ncp -R "$WERK_HELD_BASE" "$work/copy"\ntest -d "$work/copy/project/.git" || { echo "the copy has no repository"; exit 2; }\ncd "$WERK_HELD_CHECKOUT"\n${look}\n`,
  ),
  say(`{"step":"s1","status":"bound","note":"n"}`),
  result(0.2),
];

const STEP = "Given a project\nWhen the work is done\nThen the file done.txt exists";
const OLD = "Given a project\nWhen the work is done\nThen the file old.txt exists";
const author = (text = STEP): Step[] => [say(`${text}\nCards: app`), result(0.1)];

/** Writes the steps of app/01 as an earlier build left them from the first version of the card `app`, then the person retitles the card, so that the steps are stale. */
async function staleSteps() {
  const events = readFileSync(join(proj, ".werk", "log.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const folder = folderOf("app-01");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "steps.json"), JSON.stringify({ ticket: "app/01", steps: [{ id: "s1", text: OLD, cards: ["app"] }], versions: { s1: cardVersions(events, ["app"]) } }));
  await ok(["reopen", "app", "--reason", "postponed", "--why", "The title is wrong.", "--actor", "you"]);
  await ok(["retitle", "app", "A new title", "--actor", "you"]);
  await ok(["status", "app", "decided", "--actor", "you"]);
  const after = readFileSync(join(proj, ".werk", "log.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  check(cardVersions(after, ["app"]).app !== cardVersions(events, ["app"]).app, "the card has no newer version after the retitle");
}

const UNBOUND = say(`{"step":"s1","status":"unbound","note":"the test cannot be written"}`);
const CAPABILITY = (owner: string) => say(`{"step":"s1","status":"unbound","capability":"the start of a build pass","owner":"${owner}","note":"n"}`);

async function main() {
  if (scenario === "50.1") {
    play({ builder: [reply({ "done.txt": "x\n" })], authors: [[say(`### s1\n${STEP}\nCards: app`), result(0.1)]], binders: [bound('test -f done.txt')] });
    await serve();
    await decideApp();
    // The steps of an earlier build rest on the first version of the card. The person retitles the card, then the ticket is placed on the new version.
    await staleSteps();
    await place({ "01-one.md": ticketText("One") });
    const ran = await werk(["run", "app", "--wait"]);
    check(ran.code === 0, `werk run exit ${ran.code}: ${ran.err}${ran.out}`);
    const records = readRecords(scriptPath) as Rec[];
    const authorAt = records.findIndex((r) => r.kind === "launch" && r.role === "step-author");
    const binderAt = records.findIndex((r) => r.kind === "launch" && r.role === "binder");
    check(authorAt >= 0, "the step author was not started");
    check(binderAt < 0 || authorAt < binderAt, "the binder started before the step author rewrote the step");
    const asked = messages("step-author");
    check(asked.length === 1, `step author asked ${asked.length} times`);
    check((asked[0]?.text as string).includes(OLD), "the author was not shown the old step");
    check((asked[0]?.text as string).includes("A new title"), "the author was not shown the card as it is now");
    const bindText = messages("binder")[0]?.text as string | undefined;
    check(bindText?.includes(STEP) && !bindText.includes("old.txt"), `the binder did not get the rewritten step: ${bindText}`);
    const file = JSON.parse(readFileSync(join(folderOf("app-01"), "steps.json"), "utf8"));
    check(JSON.stringify(file.steps) === JSON.stringify([{ id: "s1", text: STEP, cards: ["app"] }]), `steps file: ${JSON.stringify(file.steps)}`);
    const t = (await board()).tickets.find((x) => x.id === "app/01");
    check(JSON.stringify(held(t)) === JSON.stringify([["s1", "green"]]), `the rewritten step did not end on its own result: ${JSON.stringify(held(t))}`);
    check(t?.column === "done", `ticket column ${t?.column}`);
  } else if (scenario === "50.1b") {
    play({ builder: [reply({ "done.txt": "x\n" })], authors: [[say("### s1\nDROP"), result(0.1)]], binders: [bound("exit 1")] });
    await serve();
    await decideApp();
    await staleSteps();
    await place({ "01-one.md": ticketText("One") });
    const ran = await werk(["run", "app", "--wait"]);
    check(ran.code === 0, `werk run exit ${ran.code}: ${ran.err}${ran.out}`);
    check(launches("binder").length === 0, "a binder ran for a dropped step");
    const t = (await board()).tickets.find((x) => x.id === "app/01");
    check(!(t?.held ?? []).some((h: Rec) => h.step === "s1"), `the dropped step shows: ${JSON.stringify(t?.held)}`);
    check(t?.column === "done" && t?.passes === 1, `ticket: ${t?.column} ${t?.passes}`);
    const digest = (await board()).runs[0]?.digest ?? "";
    check(!/s1 (red|not run)/.test(digest), `the digest lists the dropped step: ${digest}`);
  } else if (scenario === "50.2" || scenario === "50.3") {
    const red = scenario === "50.3";
    // Ticket 1 builds one.txt with 1. Ticket 2 overwrites it, so the kept test of ticket 1 fails on the merged tree.
    play({
      builder: [reply({ "one.txt": "1\n" }), reply({ "one.txt": "2\n", "two.txt": "2\n" })],
      authors: [author(), author()],
      binders: [
        bound('grep -qx 1 one.txt || { echo "no Rename button"; exit 1; }'),
        bound("test -f two.txt"),
        // The final run binds ticket 1's step once more from its text.
        bound(red ? 'echo "no Rename button, still"; exit 1' : 'grep -qx 2 one.txt'),
      ],
    });
    await serve();
    await decideApp();
    await place({ "01-one.md": ticketText("One"), "02-two.md": ticketText("Two", "1") });
    const ran = await werk(["run", "app", "--wait"]);
    check(ran.code === 0, `werk run exit ${ran.code}: ${ran.err}${ran.out}`);
    const b = await board();
    const first = b.tickets.find((x) => x.id === "app/01");
    check(launches("binder").length === 3, `the step was bound ${launches("binder").length - 2} more times in the final run, expected once`);
    const again = messages("binder")[2]?.text as string;
    check(again.includes("write the test from the step text alone"), "the new binding was not from the step text alone");
    check(!again.includes("no Rename button"), "the new binder was shown the output of the kept test");
    check(b.tickets.every((t) => t.column === "done"), `tickets: ${b.tickets.map((t) => t.column)}`);
    const kept = readFileSync(join(folderOf("app-01"), "tests", "s1.check.sh"), "utf8");
    if (!red) {
      check(JSON.stringify(held(first, "heldFinal")) === JSON.stringify([["s1", "green"]]), `final: ${JSON.stringify(first?.heldFinal)}`);
      check(kept.includes("grep -qx 2") && !kept.includes("no Rename button"), `the new test did not replace the kept one:\n${kept}`);
      const digest = b.runs[0]?.digest ?? "";
      check(!digest.includes("in the final run"), `the digest lists the green step: ${digest}`);
    } else {
      check(JSON.stringify(held(first, "heldFinal")) === JSON.stringify([["s1", "red"]]), `final: ${JSON.stringify(first?.heldFinal)}`);
      const note = first?.heldFinal?.[0]?.note as string;
      check(note.includes("no Rename button") && note.includes("no Rename button, still"), `the record lacks one of the outputs: ${note}`);
      check(note.indexOf("kept test") >= 0 && note.indexOf("new test") >= 0, `the record does not tell the two outputs apart: ${note}`);
      check(kept.includes("grep -qx 1"), `the kept test was replaced by a failing one:\n${kept}`);
    }
  } else if (scenario === "50.4" || scenario === "50.4b") {
    const own = scenario === "50.4b";
    // Ticket 1's step needs what ticket 2 builds (or what ticket 1 itself builds, in 50.4b).
    play({
      builder: [reply({ "one.txt": "1\n" }), reply({ "two.txt": "2\n" }), reply({ "three.txt": "3\n" })],
      authors: [author(), author()],
      binders: own
        ? [[CAPABILITY("self"), result(0.2)], [CAPABILITY("self"), result(0.2)], bound("test -f two.txt"), bound("test -f two.txt")]
        : [[CAPABILITY("app/02"), result(0.2)], bound("test -f two.txt"), bound("test -f two.txt")],
    });
    await serve();
    await decideApp();
    await place({ "01-one.md": ticketText("One"), "02-two.md": ticketText("Two", "1") });
    const ran = await werk(["run", "app", "--wait"]);
    check(ran.code === 0, `werk run exit ${ran.code}: ${ran.err}${ran.out}`);
    const b = await board();
    const first = b.tickets.find((x) => x.id === "app/01");
    if (own) {
      // The ticket owns the operation and did not build it: the step is red and goes back to the builder.
      const prompts = messages("builder");
      check(prompts.length >= 2, `the builder had ${prompts.length} passes`);
      check((prompts[1]?.text as string).includes("A held-out step failed"), "the builder was not told about a red step");
      check((prompts[1]?.text as string).includes("the code lacks the start of a build pass"), "the red step does not name the missing operation");
      return;
    }
    check(first?.column === "done" && first?.passes === 1, `ticket 1: ${first?.column} ${first?.passes}`);
    check(JSON.stringify(held(first)) === JSON.stringify([["s1", "not-run"]]), `held: ${JSON.stringify(held(first))}`);
    check((first?.held?.[0]?.note as string).includes("app/02"), `note: ${first?.held?.[0]?.note}`);
    const digest = b.runs[0]?.digest ?? "";
    check(digest.includes("app/01 s1 not run"), `digest: ${digest}`);
    check(!digest.includes("app/01 s1 red"), `digest: ${digest}`);
    // The board shows a not-run step with a grey badge, apart from the red one.
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1300, height: 900 } });
      await page.goto(`${url}/board/app/01`);
      await page.waitForLoadState("networkidle").catch(() => {});
      const drawer = page.locator('[data-drawer="app/01"]');
      await drawer.waitFor({ timeout: 15000 });
      const badge = drawer.locator("[data-badge], [data-tag], [data-chip-state], span").filter({ hasText: /^\s*not run\s*$/i }).first();
      await badge.waitFor({ timeout: 8000 }).catch(() => {
        throw new Error("FAIL: the drawer of app/01 shows no not-run badge for its held-out step");
      });
      const attrs = await badge.evaluate((el) => `${el.className} ${[...el.attributes].map((a) => `${a.name}=${a.value}`).join(" ")}`);
      check(!/red|stale|destructive|danger/i.test(attrs), `the not-run badge looks red: ${attrs}`);
    } finally {
      await browser.close();
    }
  } else if (scenario === "50.5") {
    // Ticket 1's step goes red on the merged tree and ticket 3's step is not run; ticket 2 is green.
    play({
      builder: [reply({ "one.txt": "1\n" }), reply({ "one.txt": "2\n", "two.txt": "2\n" }), reply({ "three.txt": "3\n" })],
      authors: [author(), author(), author()],
      binders: [
        bound('grep -qx 1 one.txt || { echo "one.txt changed"; exit 1; }'),
        bound("test -f two.txt"),
        // The binder cannot bind ticket 3's step, in its build and in the final run: the step is not run.
        [UNBOUND, result(0.2)],
        // The final run: ticket 1's step is bound again and fails again. Ticket 3's step is bound again and is unbound again.
        bound('echo "one.txt still changed"; exit 1'),
        [UNBOUND, result(0.2)],
      ],
    });
    await serve();
    await decideApp();
    await place({ "01-one.md": ticketText("One"), "02-two.md": ticketText("Two", "1"), "03-three.md": ticketText("Three", "2") });
    const ran = await werk(["run", "app", "--wait"]);
    check(ran.code === 0, `werk run exit ${ran.code}: ${ran.err}${ran.out}`);
    const b = await board();
    check(b.tickets.length === 3, `a ticket was filed for a step: ${b.tickets.map((t) => t.id)}`);
    check(b.tickets.every((t) => t.column === "done" && t.archived === undefined), `tickets: ${b.tickets.map((t) => `${t.id}:${t.column}`)}`);
    const t1 = b.tickets.find((x) => x.id === "app/01");
    const t3 = b.tickets.find((x) => x.id === "app/03");
    check(JSON.stringify(held(t1, "heldFinal")) === JSON.stringify([["s1", "red"]]), `ticket 1 final: ${JSON.stringify(t1?.heldFinal)}`);
    check(JSON.stringify(held(t3, "heldFinal")) === JSON.stringify([["s1", "not-run"]]), `ticket 3 final: ${JSON.stringify(t3?.heldFinal)}`);
    const digest = b.runs[0]?.digest ?? "";
    const lines = digest.split("\n");
    const redLine = lines.findIndex((l) => l.includes("app/01 s1 red in the final run"));
    const notRunLine = lines.findIndex((l) => l.includes("app/03 s1 not run in the final run"));
    check(redLine >= 0, `the digest has no line for the red step:\n${digest}`);
    check(notRunLine >= 0, `the digest has no line for the not-run step:\n${digest}`);
    check(redLine !== notRunLine, "the red step and the not-run step share a line");
    check(b.runs[0]?.gate === "open", `G2 is ${b.runs[0]?.gate}`);
    // Only steps with no test were bound in the final run: ticket 2's kept test ran without a binder.
    const binds = launches("binder").length;
    check(binds === 5, `binder sessions: ${binds}, expected 5 (three builds, then the two steps that were red or unbound)`);
  } else throw new Error(`unknown scenario ${scenario}`);
}

let failure: unknown;
try {
  await main();
} catch (e) {
  failure = e;
} finally {
  if (server) {
    server.kill();
    await server.exited;
  }
  try {
    const core = JSON.parse(readFileSync(join(proj, ".werk", "core.json"), "utf8")) as { pid: number };
    process.kill(core.pid, "SIGTERM");
  } catch {}
  rmSync(work, { recursive: true, force: true });
}
if (failure) {
  console.error(failure instanceof Error ? failure.message : failure);
  process.exit(1);
}
console.log(`${scenario} ok`);
