// v0/34 steps: the settings, ports and scratch map of a build, on a copy of the base project, with a scripted builder and a real target repository.
// Usage: bun m25.ts <scenario>   (WERK_BASE is the base project; WERK_ROOT is the checkout)
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

const root = process.env.WERK_ROOT as string;
const base = process.env.WERK_BASE as string;
if (!root || !base) throw new Error("WERK_ROOT and WERK_BASE must be set");
const cli = `${root}/core/program/src/cli.ts`;
const scenario = process.argv[2] as string;

const work = realpathSync(mkdtempSync(join(tmpdir(), "p34-")));
const proj = join(work, "proj");
cpSync(base, proj, { recursive: true });
const scriptPath = join(work, "script.json");

const env: Record<string, string> = {
  ...(process.env as Record<string, string>),
  BUN_OPTIONS: `--tsconfig-override=${root}/.werk-heldout/m25_tsconfig.json`,
  PATH: [`${root}/testing/fake-agent/bin`, ...(process.env.PATH ?? "").split(delimiter)].join(delimiter),
  WERK_FAKE_SCRIPT: scriptPath,
  // The ranges of the trees come from the range this run owns, and their records sit in the run's own folder.
  WERK_TREE_PORT_FIRST: process.env.WERK_PORT_FIRST ?? "41000",
  WERK_TREE_PORT_LAST: process.env.WERK_PORT_LAST ?? "41099",
  WERK_TREE_PORT_SIZE: "10",
  WERK_TREE_PORTS_DIR: join(work, "ports"),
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
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const lines = (path: string) => (existsSync(path) ? readFileSync(path, "utf8").split("\n").filter(Boolean) : []);
const runDigest = async () =>
  until(async () => {
    const g = await werk(["gate", "login"]);
    return /is open/.test(g.out) ? g.out : undefined;
  }, "G2 to open on the run digest", 90000);

let failure: unknown;
try {
  if (scenario === "34.2") {
    const pids = join(work, "pids");
    const server = join(root, ".werk-heldout", "p34_server.ts");
    // The check starts a server on the first port of its range, waits until it listens, and exits. Red until good.txt exists.
    // A server that cannot bind (a port in use) writes no ready file, so the check fails with "cannot bind".
    const recipe = [
      `f=${work}/ready.$$$$`,
      `${process.execPath} ${server} "$$WERK_PORT_FIRST" $$f >/dev/null 2>&1 & true`,
      `for i in $$(seq 1 100); do [ -f $$f ] && break; sleep 0.1; done`,
      `[ -f $$f ] || { echo "cannot bind $$WERK_PORT_FIRST"; exit 1; }`,
      `cat $$f >> ${pids}`,
      `echo started`,
      `test -f good.txt || { echo "good.txt is missing"; exit 1; }`,
    ].join("; ");
    await project({ "01-one.md": ticketText("One") }, { test: recipe }, [reply({ "bad.txt": "x\n" }), reply({ "good.txt": "y\n" })]);
    const start = await werk(["run", "login"]);
    check(start.code === 0, `werk run login: ${start.err}${start.out}`);
    await runDigest();
    const ends = boardEvents().filter((e) => e.type === "board:pass-ended");
    const tail = readdirSync(join(proj, ".werk", "checks")).map((n) => readFileSync(join(proj, ".werk", "checks", n), "utf8")).join("|");
    check(ends.length === 2 && ends[0]?.result === "red" && ends[1]?.result === "green", `passes: ${JSON.stringify(ends.map((e) => [e.result, e.class]))} checks: ${tail}`);
    const started = lines(pids).map(Number);
    // Pass 1 (red), pass 2 (green) and the merge check each started one server.
    check(started.length === 3, `three servers were started by the checks: ${started}`);
    for (const pid of started) check(!alive(pid), `the server ${pid} left by a check is still running`);
    const outputs = readdirSync(join(proj, ".werk", "checks")).map((n) => readFileSync(join(proj, ".werk", "checks", n), "utf8"));
    check(!outputs.some((t) => t.includes("cannot bind")), `a check failed on a port in use: ${outputs.join("|")}`);
  } else if (scenario === "34.4") {
    const mapLog = join(proj, ".werk", "log.jsonl");
    await project(
      { "01-one.md": ticketText("One") },
      { test: "true" },
      [
        [
          { run: 'werk add scratch-card --title "A scratch card" --why "w" --parent what --who me' },
          { run: "werk show scratch-card" },
          { run: 'echo SCRATCH=$(dirname "$(dirname "$(command -v werk)")")' },
          { edit: { path: "one.txt", content: "1\n" } },
          result(),
        ],
      ],
    );
    const before = lines(mapLog).length;
    check(before > 0, "the real log has lines");
    const start = await werk(["run", "login"]);
    check(start.code === 0, `werk run login: ${start.err}${start.out}`);
    await runDigest();
    const runs = readRecords(join(work, "script.json")).filter((r) => r.kind === "run") as { code: number; text: string }[];
    check(runs.length === 3, `three runs: ${JSON.stringify(runs)}`);
    check(runs[0]?.code === 0, `werk add in the builder: ${runs[0]?.text}`);
    check(runs[1]?.code === 0 && runs[1].text.includes("scratch-card"), `the card shows in the scratch map: ${runs[1]?.text}`);
    check(lines(mapLog).length === before, `the real log grew from ${before} to ${lines(mapLog).length}`);
    check(!lines(mapLog).join("\n").includes("scratch-card"), "the test card is in the real log");
    const scratch = /SCRATCH=(\S+)/.exec(runs[2]?.text ?? "")?.[1];
    check(scratch && scratch !== proj, `the scratch folder is named: ${runs[2]?.text}`);
    check(!existsSync(scratch as string), `the scratch map ${scratch} still exists after the build`);
  } else throw new Error(`unknown scenario ${scenario}`);
  console.log(`ok ${scenario}`);
} catch (e) {
  failure = e;
  if (process.env.M25_DEBUG) for (const ev of boardEvents()) console.log(JSON.stringify(ev));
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

function readRecords(path: string): { kind: string; role?: string; text?: string; code?: number }[] {
  const rec = `${path}.launches.jsonl`;
  return existsSync(rec) ? readFileSync(rec, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l)) : [];
}
