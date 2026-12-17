// v0/35 steps: the grader of a pass, on a copy of the base project, with a scripted builder and a scripted grader.
// Usage: bun g35.ts <scenario>   (WERK_BASE is the base project; WERK_ROOT is the checkout)
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

const root = process.env.WERK_ROOT as string;
const base = process.env.WERK_BASE as string;
if (!root || !base) throw new Error("WERK_ROOT and WERK_BASE must be set");
const cli = `${root}/core/program/src/cli.ts`;
const scenario = process.argv[2] as string;

const work = realpathSync(mkdtempSync(join(tmpdir(), "g35-")));
const proj = join(work, "proj");
cpSync(base, proj, { recursive: true });
const scriptPath = join(work, "script.json");

const env: Record<string, string> = {
  ...(process.env as Record<string, string>),
  BUN_OPTIONS: `--tsconfig-override=${root}/.werk-heldout/g35_tsconfig.json`,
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
const verdict = (item: string, score: number, extra: { gap?: string; decision?: boolean; regression?: boolean } = {}): string =>
  JSON.stringify({ item, score, gap: score < 3 ? "a gap" : "", ...extra });
const grade = (...lines: string[]): Step[] => [say(lines.join("\n")), result(0.1)];
const play = (builder: Step[][], grader: Step[][]) =>
  writeFileSync(scriptPath, JSON.stringify({ roles: { builder: { replies: builder }, grader: { replies: grader } } }));

const git = (cwd: string, ...args: string[]) =>
  Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, stdout: "pipe", stderr: "pipe" }).stdout.toString().trim();

async function werk(args: string[]) {
  const p = Bun.spawn([process.execPath, cli, ...args], { cwd: proj, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { out, err, code };
}
async function ok(args: string[]) {
  const r = await werk(args);
  if (r.code !== 0) throw new Error(`FAIL: werk ${args.join(" ")} exit ${r.code}: ${r.err}${r.out}`);
  return r.out;
}
function check(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`FAIL: ${msg}`);
}
async function until<T>(read: () => T | undefined | false | Promise<T | undefined | false>, what: string, ms = 60000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await read();
    if (v) return v;
    if (Date.now() > end) throw new Error(`FAIL: timed out waiting for ${what}`);
    await Bun.sleep(50);
  }
}

const ticketText = (title: string, criteria: string[]) =>
  `title: ${title}\ncites: login\nblocked_by: \nstories: 1\ntouches: ${title.toLowerCase().replaceAll(" ", "-")}\n\n## What to build\n\nBuild ${title}.\n\n## Acceptance criteria\n\n${criteria.map((c) => `- [ ] ${c}`).join("\n")}\n\n## Checks\n\n- \`make test\`\n`;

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
async function wire(name: string): Promise<any> {
  const r = await fetch(`${url}/api/${name}`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  const e = (await r.json()) as { ok: boolean; result: unknown; error?: string };
  if (!e.ok) throw new Error(`FAIL: ${name}: ${e.error}`);
  return e.result;
}

/** A decided card `login`, a ticket with the given criteria, a target repository, and the ticket placed. */
async function project(criteria: string[], builder: Step[][], grader: Step[][]) {
  play(builder, grader);
  await serve();
  await ok(["add", "login", "--title", "Login", "--why", "People sign in.", "--parent", "what", "--who", "you", "--unchallenged", "no other way to sign in was weighed", "--actor", "you"]);
  await ok(["accept", "login", "--actor", "you"]);
  await ok(["kill", "login", "--form", "revisit", "--actor", "you"]);
  await ok(["status", "login", "decided", "--actor", "you"]);
  const plan = join(proj, ".werk", "plan", "login");
  mkdirSync(join(plan, "tickets"), { recursive: true });
  writeFileSync(join(plan, "tickets", "01-one.md"), ticketText("One", criteria));
  writeFileSync(join(plan, "spec.md"), "## User stories\n\n1. As a person, I want it.\n");
  const dir = join(work, "target");
  mkdirSync(dir);
  git(dir, "init", "-q", "-b", "main");
  writeFileSync(join(dir, "Makefile"), "test:\n\t@true\n");
  writeFileSync(join(dir, "README"), "target\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "start");
  await ok(["target", dir]);
  await ok(["ticket", "place", "login"]);
}

function readRecords(): { kind: string; role?: string; text?: string }[] {
  const rec = `${scriptPath}.launches.jsonl`;
  return existsSync(rec) ? readFileSync(rec, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l)) : [];
}
const prompts = (role: string) => readRecords().filter((r) => r.kind === "message" && r.role === role).map((r) => r.text ?? "");
const items = (text: string) => text.slice(text.indexOf("## Items to judge"), text.indexOf("## How to answer"));
const board = async () => (await wire("board.list")).tickets[0];
const passSteps = async () => (await wire("pipeline.read")).steps.filter((s: any) => s.kind === "pass");
const reviewRan = async (): Promise<boolean> => {
  const steps = (await wire("pipeline.read")).steps as { kind: string; label?: string }[];
  const launched = readRecords().some((r) => r.kind === "launch" && /review/i.test(r.role ?? ""));
  return launched || steps.some((s) => /review/i.test(s.kind) || /review/i.test(s.label ?? ""));
};
const finish = async () => {
  await ok(["run", "login", "--wait"]);
};

let failure: unknown;
try {
  if (scenario === "35.1") {
    await project(
      ["One works.", "One also logs out."],
      [reply({ "a.txt": "1\n" }), reply({ "b.txt": "2\n" })],
      [
        grade(verdict("criterion-1", 2, { gap: "a.txt is empty, see a.txt line 1" }), verdict("criterion-2", 4), verdict("card:login", 4), verdict("scope", 4)),
        grade(verdict("criterion-1", 4), verdict("criterion-2", 4), verdict("card:login", 4), verdict("scope", 4)),
      ],
    );
    await finish();
    const passes = await passSteps();
    check(passes.length === 2, `two passes: ${JSON.stringify(passes)}`);
    check(passes[0].result === "red", `pass 1 is red: ${JSON.stringify(passes[0])}`);
    check(passes[1].result === "green", `pass 2 is green: ${JSON.stringify(passes[1])}`);
    const pipe = (await wire("pipeline.read")).steps as any[];
    const inPass1 = pipe.filter((s) => s.parent === passes[0].id || String(s.id).startsWith(`${passes[0].id}.`));
    check(!inPass1.some((s) => /review/i.test(s.kind) || /review/i.test(s.label ?? "")), `no review step in pass 1: ${JSON.stringify(inPass1)}`);
    const b = prompts("builder");
    check(b.length === 2, `two builder prompts: ${b.length}`);
    check(b[1]?.includes("criterion-1") && b[1].includes("a.txt is empty, see a.txt line 1"), `second brief holds the gap with its test file: ${b[1]}`);
    check(!b[1]?.includes("criterion-2 ("), "second brief names only the failed criterion");
    const ticket = await board();
    check(ticket?.lastGrade && ticket.lastGrade.lines.length === 4, `the grade is kept with the ticket: ${JSON.stringify(ticket)}`);
    check(ticket.column === "done" && ticket.passes === 2, `ticket done in 2 passes: ${JSON.stringify(ticket)}`);
  } else if (scenario === "35.2") {
    await project(
      ["One works."],
      [reply({ "a.txt": "1\n" }), reply({ "b.txt": "2\n" })],
      [
        grade(verdict("criterion-1", 2, { gap: "a.txt is empty" }), verdict("card:login", 4), verdict("scope", 4)),
        grade(verdict("criterion-1", 4), verdict("card:login", 2), verdict("scope", 4)),
      ],
    );
    await finish();
    const passes = await passSteps();
    check(passes.length === 2 && passes[0].result === "red", `pass 1 red: ${JSON.stringify(passes)}`);
    const ticket = await board();
    const card = ticket?.lastGrade?.lines.find((l: any) => l.item === "card:login");
    check(card && card.score === 2 && card.passed === true && card.regression === false, `the card line does not fail: ${JSON.stringify(card)}`);
    check(passes[1].result === "green", `pass 2 is green: ${JSON.stringify(passes[1])}`);
    check(ticket.column === "done" && ticket.passes === 2, `ticket done in 2 passes: ${JSON.stringify(ticket)}`);
    check(await reviewRan(), "the review runs for the second pass: no review step or session exists");
  } else if (scenario === "35.3") {
    await project(
      ["One works."],
      [reply({ "a.txt": "1\n" }), reply({ "b.txt": "2\n" }), reply({ "c.txt": "3\n" })],
      [
        grade(verdict("criterion-1", 2, { gap: "a.txt is empty" }), verdict("card:login", 4), verdict("scope", 4)),
        grade(verdict("criterion-1", 4), verdict("card:login", 2, { gap: "login no longer asks for a password, see b.txt", regression: true }), verdict("scope", 4)),
        grade(verdict("criterion-1", 4), verdict("card:login", 4), verdict("scope", 4)),
      ],
    );
    await finish();
    const passes = await passSteps();
    check(passes.length === 3, `three passes: ${JSON.stringify(passes)}`);
    check(passes[1].result === "red", `pass 2 is red: ${JSON.stringify(passes[1])}`);
    const b = prompts("builder");
    check(b.length === 3, `three builder prompts: ${b.length}`);
    check(b[2]?.includes("card:login") && b[2].includes("login no longer asks for a password, see b.txt"), `pass 3 brief holds the card gap: ${b[2]}`);
    check(!b[2]?.includes("- criterion-1 ("), "pass 3 brief does not name the closed criterion");
  } else if (scenario === "35.4") {
    await project(
      ["C1 works.", "C2 works.", "C3 works."],
      [reply({ "a.txt": "1\n" }), reply({ "b.txt": "2\n" })],
      [
        grade(verdict("criterion-1", 5), verdict("criterion-3", 5), verdict("card:login", 5), verdict("scope", 5)),
        grade(verdict("criterion-2", 1, { gap: "C2 is not built, see a.txt" })),
        grade(verdict("criterion-1", 5), verdict("criterion-2", 5), verdict("criterion-3", 5), verdict("card:login", 5), verdict("scope", 5)),
      ],
    );
    await finish();
    const asked = prompts("grader");
    check(asked.length === 3, `three grader prompts: ${asked.length}`);
    const second = items(asked[1] ?? "");
    check(second.includes("- criterion-2:"), `the question names C2: ${second}`);
    check(!/criterion-1|criterion-3|card:login|- scope/.test(second), `the question names no other item: ${second}`);
    const passes = await passSteps();
    check(passes[0].result === "red", `pass 1 is red: ${JSON.stringify(passes[0])}`);
    const b = prompts("builder");
    check(b[1]?.includes("criterion-2") && b[1].includes("C2 is not built, see a.txt"), `the next brief holds the C2 gap: ${b[1]}`);
    const steps = (await wire("pipeline.read")).steps as any[];
    const grader1 = steps.filter((s) => s.kind === "agent" && s.parent === `${passes[0].id}.grade`);
    const asks = grader1.map((s) => String(s.label));
    check(grader1.length === 2, `pass 1 record holds two grader questions: ${JSON.stringify(asks)}`);
    check(/re-ask/.test(asks[1] ?? "") && !/re-ask/.test(asks[0] ?? ""), `one extra question: ${JSON.stringify(asks)}`);
    const lines = (await board())?.lastGrade;
    check(lines && lines.missing.length === 0, `no item left out at the last grade: ${JSON.stringify(lines)}`);
  } else if (scenario === "35.5") {
    await project(
      ["One works."],
      [reply({ "a.txt": "1\n" }), [{ wait: 60000 }, result()], reply({ "c.txt": "3\n" })],
      [
        grade(verdict("criterion-1", 2, { gap: "a.txt does not do it" }), verdict("card:login", 5), verdict("scope", 5)),
        grade(verdict("criterion-1", 5), verdict("card:login", 5), verdict("scope", 2)),
      ],
    );
    check((await werk(["run", "login"])).code === 0, "werk run login starts");
    await until(async () => (await wire("board.list")).pulsing.includes("login/01") && prompts("builder").length === 2, "the second pass of the first build");
    check((await werk(["run", "login", "--stop"])).code === 0, "stop");
    const stopped = await board();
    check(stopped.lastGrade?.lines.find((l: any) => l.item === "criterion-1")?.passed === false, `the last grade holds the open gap: ${JSON.stringify(stopped.lastGrade)}`);
    check((await werk(["run", "login", "--wait"])).code === 0, "the new build ends");
    const asked = prompts("grader");
    check(asked.length === 2, `two grader prompts: ${asked.length}`);
    const second = asked[1] ?? "";
    check(second.includes("The earlier grade"), "the new first grade receives the earlier grade");
    check(second.includes("- criterion-1: score 2, gap: a.txt does not do it"), `the earlier gap is in the prompt: ${second}`);
    check(/A line that passed fails only for a regression/.test(second), "passed lines are checked only for a regression");
    check(/A small detail that the earlier grade could have named does not fail it/.test(second), "a small detail does not fail");
    const ticket = await board();
    check(ticket.column === "done" && ticket.builds === 2, `the new build ends done: ${JSON.stringify(ticket)}`);
    const scope = ticket.lastGrade?.lines.find((l: any) => l.item === "scope");
    check(scope && scope.score === 2 && scope.passed === true, `a low score on a passed line without a flag does not fail: ${JSON.stringify(scope)}`);
  } else throw new Error(`unknown scenario ${scenario}`);
  console.log(`ok ${scenario}`);
} catch (e) {
  failure = e;
} finally {
  server?.kill();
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
