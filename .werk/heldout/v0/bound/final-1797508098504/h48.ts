// v0/48 steps: a model step waits while the connection to the provider is down.
// Each scenario runs this checkout's own server on a copy of the base project, with a scripted fake agent and a real probe
// that reaches a stub provider on a port of the range the checks own. Usage: bun h48.ts <scenario>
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

const work = realpathSync(mkdtempSync(join(tmpdir(), "h48-")));
const proj = join(work, "proj");
cpSync(base, proj, { recursive: true });
const scriptPath = join(work, "script.json");
const marks = join(work, "marks");
mkdirSync(marks);

const first = Number(process.env.WERK_PORT_FIRST);
const last = Number(process.env.WERK_PORT_LAST);
if (!Number.isInteger(first) || !Number.isInteger(last)) throw new Error("WERK_PORT_FIRST and WERK_PORT_LAST must be set");

// The stub of the model provider: any answer means up, no answer means down.
let provider: ReturnType<typeof Bun.serve> | undefined;
let providerPort = 0;
function startProvider(): void {
  const fetch = () => new Response("ok");
  if (providerPort) {
    provider = Bun.serve({ port: providerPort, hostname: "127.0.0.1", fetch });
    return;
  }
  for (let p = last; p >= first; p--) {
    try {
      provider = Bun.serve({ port: p, hostname: "127.0.0.1", fetch });
      providerPort = p;
      return;
    } catch {}
  }
  throw new Error("no free port in the range for the provider stub");
}
const stopProvider = () => {
  provider?.stop(true);
  provider = undefined;
};

type Step = Record<string, unknown>;
const result = (usd = 0.25): Step => ({ event: { type: "result", subtype: "success", is_error: false, total_cost_usd: usd, duration_ms: 10 } });
const edit = (path: string, content: string): Step => ({ edit: { path, content } });
const run = (cmd: string): Step => ({ run: cmd });
const say = (text: string): Step => ({ event: { type: "assistant", message: { id: "m1", content: [{ type: "text", text }] } } });
const failed = (text: string): Step[] => [{ event: { type: "result", subtype: "error_during_execution", is_error: true, result: text, total_cost_usd: 0 } }];
const TIMEOUT = "API Error: Request timed out.";
const ok = (files: Record<string, string>): Step[] => [...Object.entries(files).map(([p, c]) => edit(p, c)), result()];
const verdict = (item: string) => JSON.stringify({ item, score: 5, gap: "" });
const PASS_ALL = [say(["criterion-1", "card:login", "scope"].map(verdict).join("\n")), result(0.1)];
const quiet = (): Step[][] => Array.from({ length: 30 }, () => [say("Nothing to report."), result(0.1)]);
const go = (name: string) => join(marks, name);
/** Blocks the fake agent's session until the test creates the named mark; the first mark tells the test that the session runs. */
const hold = (name: string) => run(`touch ${marks}/${name}.$(basename "$PWD"); until [ -f ${marks}/${name}.go ]; do sleep 0.05; done`);

function play(builder: Step[][], grader: Step[][] = Array.from({ length: 30 }, () => PASS_ALL)): void {
  writeFileSync(
    scriptPath,
    JSON.stringify({ roles: { builder: { replies: builder }, grader: { replies: grader }, reviewer: { replies: quiet() }, "visual-judge": { replies: quiet() } } }),
  );
}

const env: Record<string, string> = {
  ...(process.env as Record<string, string>),
  BUN_OPTIONS: `--tsconfig-override=${root}/.werk-heldout/m25_tsconfig.json`,
  PATH: [`${root}/testing/fake-agent/bin`, ...(process.env.PATH ?? "").split(delimiter)].join(delimiter),
  WERK_FAKE_SCRIPT: scriptPath,
  WERK_PROBE_INTERVAL_MS: "200",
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
async function until<T>(read: () => T | undefined | false | Promise<T | undefined | false>, what: string, ms = 60000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await read();
    if (v) return v;
    if (Date.now() > end) throw new Error(`FAIL: timed out waiting for ${what}`);
    await Bun.sleep(50);
  }
}

const ticketText = (title: string) =>
  `title: ${title}\ncites: login\nblocked_by: \nstories: 1\ntouches: ${title.toLowerCase().replaceAll(" ", "-")}\n\n## What to build\n\nBuild ${title}.\n\n## Acceptance criteria\n\n- [ ] ${title} works.\n\n## Checks\n\n- \`make test\`\n`;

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

/** A decided card `login`, tickets (title by file), a target repository with a main line, and the tickets placed. */
async function project(tickets: string[], test: string, opts: { serve: boolean }) {
  if (opts.serve) await serve();
  await must(["add", "login", "--title", "Login", "--why", "People sign in.", "--parent", "what", "--who", "you", "--unchallenged", "no other way to sign in was weighed", "--actor", "you"]);
  await must(["accept", "login", "--actor", "you"]);
  await must(["kill", "login", "--form", "revisit", "--actor", "you"]);
  await must(["status", "login", "decided", "--actor", "you"]);
  const plan = join(proj, ".werk", "plan", "login");
  mkdirSync(join(plan, "tickets"), { recursive: true });
  tickets.forEach((title, i) => writeFileSync(join(plan, "tickets", `0${i + 1}-${title.toLowerCase().replaceAll(" ", "-")}.md`), ticketText(title)));
  writeFileSync(join(plan, "spec.md"), "## User stories\n\n1. As a person, I want it.\n");
  const dir = join(work, "target");
  mkdirSync(dir);
  git(dir, "init", "-q", "-b", "main");
  writeFileSync(join(dir, "Makefile"), `test:\n\t@${test}\n`);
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
const passEnds = (id: string) => boardEvents().filter((e) => e.type === "board:pass-ended" && e.id === id);
const board = async () => (await call(coreUrl(), "board.list", {})) as { tickets: Record<string, any>[]; runs: Record<string, any>[] };
const ticket = async (id: string) => (await board()).tickets.find((t) => t.id === id) as Record<string, any>;
const steps = async () => ((await call(coreUrl(), "pipeline.read", {})) as { steps: Record<string, any>[] }).steps;
const records = (): Record<string, any>[] => {
  const f = `${scriptPath}.launches.jsonl`;
  return existsSync(f) ? readFileSync(f, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l)) : [];
};
const launches = (role: string) => records().filter((r) => r.kind === "launch" && r.role === role);
const marked = (prefix: string) => readdirSync(marks).filter((f) => f.startsWith(`${prefix}.`) && !f.endsWith(".go"));
const status = (): { state: string; at: number } | undefined => {
  try {
    return JSON.parse(readFileSync(join(proj, ".werk", "connection.json"), "utf8"));
  } catch {
    return undefined;
  }
};
const statusSays = (state: string) => {
  const s = status();
  return s !== undefined && s.state === state && Date.now() - s.at < 5000;
};
/** The provider stops answering: the server's probe notices and writes the status down. */
async function outage(): Promise<void> {
  stopProvider();
  await until(() => statusSays("down"), "the probe to write the status down");
}
/** The provider answers again: the probe writes the status up. */
async function recovery(): Promise<void> {
  startProvider();
  await until(() => statusSays("up"), "the probe to write the status up");
}
const release = (name: string) => writeFileSync(go(`${name}.go`), "");

let failure: unknown;
try {
  startProvider();
  env.WERK_PROBE_URL = `http://127.0.0.1:${providerPort}`;

  if (scenario === "48.1" || scenario === "48.2") {
    // Passes 1 and 2 fail the check (each costs a pass); the session of pass 3 ends on a timeout error.
    const offline = scenario === "48.1";
    play([ok({ "bad1.txt": "1\n" }), ok({ "bad2.txt": "2\n" }), [hold("p3"), ...failed(TIMEOUT)], ok({ "good.txt": "4\n" })]);
    await project(["Add export"], 'test -f good.txt || { echo "good.txt is missing"; exit 1; }', { serve: true });
    await until(() => statusSays("up"), "the first probe");
    const started = await werk(["run", "login"]);
    check(started.code === 0, `werk run login: ${started.err}${started.out}`);
    await until(() => marked("p3").length === 1, "the session of pass 3 to run");
    const before = await ticket("login/01");
    check(before.passes === 2 && before.spent === 2 && before.free === 0, `before pass 3: ${JSON.stringify(before)}`);
    if (offline) await outage();
    else check(statusSays("up"), "the status says up while pass 3 runs");
    release("p3");
    await until(async () => (await ticket("login/01")).passes >= 3, "pass 3 to end");
    const after = await ticket("login/01");
    const ends = passEnds("login/01");
    const third = ends[2] as Ev;
    check(third && third.result === "red", `pass 3 ended red: ${JSON.stringify(ends)}`);
    const pipeline = await steps();
    const pass3 = pipeline.find((s) => s.id === "login-01.b1.p3");
    const agent3 = pipeline.filter((s) => String(s.id).startsWith("login-01.b1.p3") && s.cause !== undefined);
    if (offline) {
      check(third.class === "offline", `pass 3 is classed offline: ${JSON.stringify(third)}`);
      check(pass3 && pass3.cause === "offline", `the pipeline records pass 3 as offline: ${JSON.stringify(pass3)} ${JSON.stringify(agent3)}`);
      check(after.spent === before.spent, `the retry count changed: ${before.spent} -> ${after.spent}`);
      check(after.free === before.free, `the count of free passes that end a build changed: ${before.free} -> ${after.free}`);
    } else {
      check(third.class !== "offline", `pass 3 is not classed offline: ${JSON.stringify(third)}`);
      check(!agent3.some((s) => s.cause === "offline"), `no step of pass 3 is offline: ${JSON.stringify(agent3)}`);
      check(third.class === "infra", `the class comes from the other facts of the failure (an agent that ended with an error is infra): ${JSON.stringify(third)}`);
      // The count that the infra class gives: a free pass, so the retry count stays and one free pass is counted.
      check(after.spent === 2 && after.free === 1, `the counts that infra gives: ${JSON.stringify(after)}`);
    }
    if (offline) {
      // The pipeline view of the ticket: pass 3 is a free pass, in grey, with the class offline (the drawer's pass tabs).
      await werk(["run", "login", "--stop"]);
      await uiCheck();
    }
  } else if (scenario === "48.3x") {
    // The status is down while two tickets finish their builder sessions: the test runs go on and the model steps wait.
    play([[hold("b"), ...ok({ "out.txt": "1\n" })], [hold("b"), ...ok({ "out.txt": "2\n" })]]);
    await project(["Add export", "Fix label"], "true", { serve: true });
    await until(() => statusSays("up"), "the first probe");
    const started = await werk(["run", "login"]);
    check(started.code === 0, `werk run login: ${started.err}${started.out}`);
    await until(() => marked("b").length === 2, "both builder sessions to run");
    await outage();
    release("b");
    await until(async () => (await steps()).filter((s) => s.kind === "check" && s.result === "green").length >= 2, "both test runs to start and finish");
    // Both test runs finished during the outage. Now the model steps must stay held.
    await Bun.sleep(2000);
    check(launches("grader").length === 0, `a grader started during the outage: ${launches("grader").length}`);
    for (const id of ["login/01", "login/02"]) {
      const t = await ticket(id);
      check(t.column === "building" && t.passes === 0 && t.spent === 0, `${id} during the outage: ${JSON.stringify(t)}`);
    }
    await recovery();
    await until(() => launches("grader").length >= 2, "the held grader steps to start");
  } else if (scenario === "48.3y") {
    // Pass 1 fails the check; the session of pass 2 is cut by the outage after it left work on the branch.
    play([
      ok({ "bad1.txt": "1\n" }),
      [edit("cut.txt", "partial\n"), hold("p2"), ...failed(TIMEOUT)],
      [run(`test -f cut.txt && touch ${marks}/saw-cut`), run(`git log --format=%s | head -3 > ${marks}/log3`), edit("good.txt", "3\n"), result()],
    ]);
    const target = await project(["Add export"], 'test -f good.txt || { echo "good.txt is missing"; exit 1; }', { serve: true });
    await until(() => statusSays("up"), "the first probe");
    const started = await werk(["run", "login"]);
    check(started.code === 0, `werk run login: ${started.err}${started.out}`);
    await until(() => marked("p2").length === 1, "the session of pass 2 to run");
    await outage();
    release("p2");
    await until(async () => (await ticket("login/01")).passes >= 2, "pass 2 to end");
    const cut = await ticket("login/01");
    check(passEnds("login/01")[1]?.class === "offline", `pass 2 is offline: ${JSON.stringify(passEnds("login/01"))}`);
    check(cut.spent === 1, `no pass is spent by the cut session: ${JSON.stringify(cut)}`);
    check(typeof cut.branch === "string" && cut.branch !== "", `the ticket has a branch: ${JSON.stringify(cut)}`);
    check(git(target, "show", `${cut.branch}:cut.txt`) === "partial", "the cut session left a commit with its work on the branch");
    const tipCut = git(target, "rev-parse", cut.branch);
    await Bun.sleep(2000);
    check(launches("builder").length === 2, `a builder started during the outage: ${launches("builder").length}`);
    check((await ticket("login/01")).spent === 1, "a pass was spent during the outage");
    await recovery();
    await until(() => launches("builder").length === 3, "the interrupted builder step to start a new session");
    await until(() => existsSync(go("saw-cut")), "the new session to see the last commit's work");
    const third = launches("builder")[2] as Record<string, any>;
    const args = (third.args as string[]).join(" ");
    check(!/--resume|--continue|-c\b/.test(args), `the new session resumes the cut one: ${args}`);
    await until(() => existsSync(go("log3")) && readFileSync(go("log3"), "utf8").trim() !== "", "the log of the new session");
    check(readFileSync(go("log3"), "utf8").includes("pass 2"), `the new session starts on the commit of the cut pass: ${readFileSync(go("log3"), "utf8")}`);
    void tipCut;
  } else if (scenario === "48.4") {
    play([[hold("b"), ...ok({ "out.txt": "1\n" })]]);
    await project(["Add export"], "true", { serve: true });
    await until(() => statusSays("up"), "the first probe");
    const started = await werk(["run", "login"]);
    check(started.code === 0, `werk run login: ${started.err}${started.out}`);
    await until(() => marked("b").length === 1, "the builder session to run");
    await outage();
    release("b");
    await until(async () => (await steps()).some((s) => s.kind === "check" && s.result === "green"), "the test run to finish");
    // The grader step is ready and held. The status is refreshed every probe, so it stays fresh and down; past the minute after which
    // an unrefreshed status counts as none, the step must still be held.
    const quietFor = 75000;
    const until0 = Date.now() + quietFor;
    while (Date.now() < until0) {
      check(launches("grader").length === 0, "the grader started while the status said down");
      await Bun.sleep(1000);
    }
    check(statusSays("down"), `the status still says down: ${JSON.stringify(status())}`);
    const t = await ticket("login/01");
    check(t.column === "building" && t.passes === 0 && t.spent === 0 && !t.archive && !t.archived, `the ticket after the long outage: ${JSON.stringify(t)}`);
    const listing = await must(["ticket", "list"]);
    check(!/parked|failed|stopped/i.test(listing), `the board after the long outage: ${listing}`);
    const b = await board();
    check(b.runs.every((r) => !r.endedAt && r.pid !== null && !r.stopped), `the run after the long outage: ${JSON.stringify(b.runs)}`);
    await recovery();
    await until(() => launches("grader").length >= 1, "the grader step to start without help");
  } else if (scenario === "48.5") {
    // No server beside the build: the status file is two minutes old and says down. The build starts from a terminal and its core does not probe.
    env.WERK_PROBE_URL = "off";
    play([ok({ "one.txt": "1\n" }), ok({ "two.txt": "2\n" })], [failed("API Error: Connection error. (ECONNRESET)"), PASS_ALL]);
    const stamp = JSON.stringify({ state: "down", at: Date.now() - 120000 });
    await project(["Add export"], "true", { serve: false });
    writeFileSync(join(proj, ".werk", "connection.json"), `${stamp}\n`);
    const t0 = Date.now();
    const ran = await werk(["run", "login", "--wait"]);
    check(ran.code === 0, `werk run login --wait: ${ran.err}${ran.out}`);
    const grader = launches("grader");
    check(grader.length >= 1, "a grader session started");
    const builder = launches("builder")[0] as Record<string, any>;
    check(new Date(grader[0]?.at).getTime() - new Date(builder.at).getTime() < 30000, "the grader started at once, with no wait for the connection");
    check(Date.now() - t0 < 90000, "the build ended without a wait");
    check(readFileSync(join(proj, ".werk", "connection.json"), "utf8") === `${stamp}\n`, "no probe wrote the status");
    // The connection error of the first grader session is not classed offline: the status has no fresh answer.
    const pipeline = await steps();
    check(!pipeline.some((s) => s.cause === "offline"), `a step is offline: ${JSON.stringify(pipeline.filter((s) => s.cause))}`);
    check(!passEnds("login/01").some((e) => e.class === "offline"), `a pass is offline: ${JSON.stringify(passEnds("login/01"))}`);
    const errored = pipeline.filter((s) => s.cause === "judge-defect");
    check(errored.length >= 1, `the grader's connection error is a judge defect: ${JSON.stringify(pipeline.filter((s) => s.cause))}`);
  } else throw new Error(`unknown scenario ${scenario}`);
  console.log(`ok ${scenario}`);
} catch (e) {
  failure = e;
  if (process.env.H48_DEBUG) for (const ev of boardEvents()) console.log(JSON.stringify(ev));
} finally {
  stopProvider();
  try {
    const lock = JSON.parse(readFileSync(join(proj, ".werk", "core.json"), "utf8")) as { pid?: number };
    if (lock.pid) process.kill(lock.pid, "SIGTERM");
  } catch {}
  server?.kill();
  await Bun.sleep(300);
  rmSync(work, { recursive: true, force: true });
}
if (failure) {
  console.log(String((failure as Error).stack ?? failure));
  process.exit(1);
}
process.exit(0);

/**
 * The pipeline view of the ticket: its drawer shows pass 3 as a free pass, in grey, with the class offline.
 * The client is built into a scratch folder (the checkout's node_modules can lack the client's packages), then the project is served with it.
 */
async function uiCheck(): Promise<void> {
  const { chromium } = await import("@playwright/test");
  const dist = join(work, "dist");
  const built = Bun.spawnSync([`${root}/node_modules/.bin/vite`, "build", "--config", "h48_vite.config.ts"], {
    cwd: `${root}/.werk-heldout`,
    env: { ...env, WERK_HELDOUT_DIST: dist },
    stdout: "pipe",
    stderr: "pipe",
  });
  check(built.exitCode === 0, `the client did not build: ${built.stdout}${built.stderr}`);
  // The server of the data phase goes first: one core holds the project.
  try {
    const lock = JSON.parse(readFileSync(join(proj, ".werk", "core.json"), "utf8")) as { pid?: number };
    if (lock.pid) process.kill(lock.pid, "SIGTERM");
  } catch {}
  server?.kill();
  await Bun.sleep(1500);
  const ui = Bun.spawn([process.execPath, `${root}/.werk-heldout/k30_core.ts`, proj, dist], { cwd: proj, env: { ...env, WERK_PROBE_URL: "off" }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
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
    await page.goto(`${url}/board/login/01`);
    const drawer = page.locator('[data-drawer="login/01"]');
    await drawer.waitFor({ timeout: 15000 });
    // The pass view: a tab or a row for pass 3 that names the class offline and says the pass is free.
    const pass3 = drawer.locator("*", { hasText: /offline/i }).filter({ hasText: /pass\s*3|\b3\b/i }).last();
    check((await pass3.count()) > 0, `the drawer shows no pass 3 with the class offline: ${(await drawer.innerText()).slice(0, 400)}`);
    const text = await pass3.innerText();
    check(/free/i.test(text) || /free/i.test(await drawer.innerText()), `pass 3 is not shown as a free pass: ${text}`);
    const [r, g, b] = (await pass3.evaluate((e) => getComputedStyle(e).color)).match(/[\d.]+/g)!.map(Number) as [number, number, number];
    check(Math.max(r, g, b) - Math.min(r, g, b) <= 24, `pass 3 is not grey: rgb(${r}, ${g}, ${b})`);
  } finally {
    await browser?.close();
    ui.kill();
  }
}
