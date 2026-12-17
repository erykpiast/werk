// v0/49 steps (a killed build, a dead build found at server start, a run that waits for a healthy machine), on a copy of the base project,
// with a scripted builder and a real target repository.
// Usage: bun k49.ts <scenario>   (WERK_BASE is the base project; WERK_ROOT is the checkout)
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { call } from "../core/program/src/wire-client.ts";

const root = process.env.WERK_ROOT as string;
const base = process.env.WERK_BASE as string;
if (!root || !base) throw new Error("WERK_ROOT and WERK_BASE must be set");
const cli = `${root}/core/program/src/cli.ts`;
const scenario = process.argv[2] as string;

const work = realpathSync(mkdtempSync(join(tmpdir(), "k49-")));
const proj = join(work, "proj");
cpSync(base, proj, { recursive: true });
const scriptPath = join(work, "script.json");
const fakeBin = join(work, "bin");
mkdirSync(fakeBin);
const psCount = join(work, "ps-count");

const portFirst = process.env.WERK_PORT_FIRST ?? "41000";
const portLast = process.env.WERK_PORT_LAST ?? "41099";
const baseEnv: Record<string, string> = {
  ...(process.env as Record<string, string>),
  BUN_OPTIONS: `--tsconfig-override=${root}/.werk-heldout/m25_tsconfig.json`,
  PATH: [fakeBin, `${root}/testing/fake-agent/bin`, ...(process.env.PATH ?? "").split(delimiter)].join(delimiter),
  WERK_FAKE_SCRIPT: scriptPath,
  WERK_TREE_PORT_FIRST: portFirst,
  WERK_TREE_PORT_LAST: portLast,
  WERK_TREE_PORT_SIZE: "10",
  WERK_TREE_PORTS_DIR: join(work, "ports"),
  WERK_MACHINE_LOAD: "0",
};
delete baseEnv.WERK_SESSION;
let env = { ...baseEnv };

// A stand-in for `ps` that reports the number of processes a file names, so that a test can move the process count of the user.
writeFileSync(
  join(fakeBin, "ps"),
  `#!/bin/sh
if [ "$1" = "-U" ] && [ "$3" = "-o" ] && [ "$4" = "pid=" ] && [ -f "${psCount}" ]; then
  n=$(cat "${psCount}")
  i=0
  while [ $i -lt $n ]; do echo $((i + 100)); i=$((i + 1)); done
  exit 0
fi
exec /bin/ps "$@"
`,
);
chmodSync(join(fakeBin, "ps"), 0o755);
writeFileSync(psCount, "10");

type Step = Record<string, unknown>;
const result = (usd = 0.25): Step => ({ event: { type: "result", subtype: "success", is_error: false, total_cost_usd: usd, duration_ms: 10 } });
const edit = (path: string, content: string): Step => ({ edit: { path, content } });
const reply = (files: Record<string, string>, usd = 0.25): Step[] => [...Object.entries(files).map(([p, c]) => edit(p, c)), result(usd)];
const play = (replies: Step[][]) => writeFileSync(scriptPath, JSON.stringify({ roles: { builder: { replies } } }));
const commitStep = (msg: string): Step => ({ run: `git add -A && git -c user.name=t -c user.email=t@t commit -q -m ${msg}` });

const git = (cwd: string, ...args: string[]) =>
  Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, stdout: "pipe", stderr: "pipe" }).stdout.toString().trim();

const spawned: ReturnType<typeof Bun.spawn>[] = [];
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
async function until<T>(read: () => T | undefined | false | Promise<T | undefined | false>, what: string, ms = 60000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await read();
    if (v) return v;
    if (Date.now() > end) throw new Error(`FAIL: timed out waiting for ${what}`);
    await Bun.sleep(50);
  }
}
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const ticketText = (title: string, blockedBy = "", checks = ["test"]) =>
  `title: ${title}\ncites: login\nblocked_by: ${blockedBy}\nstories: 1\ntouches: ${title.toLowerCase().replaceAll(" ", "-")}\n\n## What to build\n\nBuild ${title}.\n\n## Acceptance criteria\n\n- [ ] ${title} works.\n\n## Checks\n\n${checks.map((c) => `- \`make ${c}\``).join("\n")}\n`;

let server: ReturnType<typeof Bun.spawn> | undefined;
let url = "";
async function serve() {
  const p = Bun.spawn([process.execPath, cli, "serve"], { cwd: proj, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  server = p;
  spawned.push(p);
  const reader = (p.stdout as ReadableStream<Uint8Array>).getReader();
  const dec = new TextDecoder();
  let seen = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) throw new Error(`FAIL: werk serve ended before it served: ${seen}`);
    seen += dec.decode(value, { stream: true });
    const m = /serving .* at (http:\/\/\S+)/.exec(seen);
    if (m) {
      url = (m[1] as string).replace(/[,.;]$/, "");
      break;
    }
  }
  void (async () => {
    for (;;) if ((await reader.read()).done) return;
  })();
  void new Response(p.stderr as ReadableStream).text();
}
const corePid = (): number | undefined => {
  try {
    return JSON.parse(readFileSync(join(proj, ".werk", "core.json"), "utf8")).pid as number;
  } catch {
    return undefined;
  }
};
/** Stops the server the way a person does: a polite signal to it and to its core. */
async function stopServer(signal: NodeJS.Signals = "SIGTERM") {
  const cpid = corePid();
  if (cpid) try { process.kill(cpid, signal); } catch {}
  server?.kill(signal);
  await Promise.race([server?.exited, Bun.sleep(20000)]);
  const end = Date.now() + 20000;
  while (cpid && alive(cpid) && Date.now() < end) await Bun.sleep(50);
}

interface Ticket { id: string; column: string; session?: { id: string; pid: number }; builds: number; passes: number; spent: number; free: number; cap: number; died?: unknown; branch?: string }
interface RunView { id: string; pid: number | null; waiting?: boolean; endedAt?: string; stopped?: string }
interface Ev { type: string; [k: string]: unknown }
const view = async (): Promise<{ tickets: Ticket[]; runs: RunView[] }> => (await call(url, "board.list", {})) as never;
const ticketOf = async (id: string) => (await view()).tickets.find((t) => t.id === id) as Ticket;
const boardEvents = (): Ev[] => {
  const f = join(proj, ".werk", "board.jsonl");
  return existsSync(f) ? readFileSync(f, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l) as Ev) : [];
};

/** A decided card `login` under the top card, a spec, tickets, a target repository with a main line, and the tickets placed. */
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

/** Makes every git call that creates the branch of a ticket fail with a lock error, as git does when the machine is under load. */
function lockBranch(target: string, ticket: string) {
  const dir = join(target, ".git", "refs", "heads", "werk-build");
  mkdirSync(dir, { recursive: true });
  const lock = join(dir, `${ticket.replace("/", "-")}.lock`);
  writeFileSync(lock, "");
  return () => rmSync(lock, { force: true });
}

const diedEnds = () => boardEvents().filter((e) => e.type === "board:pass-ended" && e.class === "died");
const builderPids = new Set<number>();
function cleanup() {
  for (const pid of builderPids) try { process.kill(pid, "SIGKILL"); } catch {}
  const run = (() => { try { return undefined; } catch { return undefined; } })();
  void run;
  for (const p of spawned) try { p.kill("SIGKILL"); } catch {}
  rmSync(work, { recursive: true, force: true });
}

let failure: unknown;
try {
  if (scenario === "49.1") {
    const seen = join(work, "seen");
    const target = await project(
      { "01-one.md": ticketText("One") },
      { test: "test -f a.txt && test -f b.txt" },
      [
        // Pass 1 commits work on the branch, then hangs until its process is killed.
        [edit("a.txt", "a\n"), commitStep("wip-a"), { run: `echo started > ${seen}.1` }, { wait: 120000 }, result()],
        // The fresh pass records what the worktree it starts from holds.
        [{ run: `git log --format=%s > ${seen}.log; ls > ${seen}.ls; git rev-parse HEAD > ${seen}.head` }, edit("b.txt", "b\n"), { wait: 25000 }, result()],
      ],
    );
    const start = await werk(["run", "login"]);
    check(start.code === 0, `werk run login: ${start.err}${start.out}`);
    const live = await until(async () => {
      const t = await ticketOf("login/01");
      return t.session && existsSync(`${seen}.1`) ? t : undefined;
    }, "the builder to commit and run");
    builderPids.add(live.session!.pid);
    const branch = "werk-build/login-01";
    await until(() => git(target, "log", "--format=%s", branch).includes("wip-a"), "the commit on the branch");
    const lastCommit = git(target, "rev-parse", branch);
    const capBefore = live.cap;
    const runBefore = (await view()).runs.find((r) => r.id === "login.r1") as RunView;
    check(runBefore.pid, "the run has a worker");
    process.kill(live.session!.pid, "SIGKILL");

    // The board shows the end with died, and the dead pass is red with no wall time and no cost.
    const ends = await until(() => (diedEnds().length > 0 ? diedEnds() : undefined), "the end with died");
    const dead = ends[0] as Ev;
    check(dead.result === "red", `the dead pass is red: ${JSON.stringify(dead)}`);
    check(dead.wallMs === 0, `zero wall time: ${JSON.stringify(dead)}`);
    check(!dead.cost, `no cost: ${JSON.stringify(dead)}`);
    check(boardEvents().some((e) => e.type === "board:build-died"), "the board records that the build died");
    check(diedEnds().length === 1, `one dead pass: ${diedEnds().length}`);

    // A fresh pass of the same ticket starts, in the same build, with the same cap.
    const fresh = await until(async () => {
      const t = await ticketOf("login/01");
      return t.session && t.session.pid !== live.session!.pid && existsSync(`${seen}.head`) ? t : undefined;
    }, "a fresh pass");
    builderPids.add(fresh.session!.pid);
    check(fresh.builds === live.builds, `same build: builds ${live.builds} -> ${fresh.builds}`);
    check(boardEvents().filter((e) => e.type === "board:build-started").length === 1, "no second build started");
    check(fresh.cap === capBefore, `same retry cap: ${capBefore} -> ${fresh.cap}`);
    check(fresh.spent === 0, `the dead pass does not count against the cap: spent ${fresh.spent}`);
    const fileList = readFileSync(`${seen}.ls`, "utf8");
    const log = readFileSync(`${seen}.log`, "utf8");
    check(fileList.includes("a.txt") && log.includes("wip-a"), `the fresh pass starts from the commit on the branch: ls ${fileList} log ${log}`);
    check(readFileSync(`${seen}.head`, "utf8").trim() === lastCommit, `the fresh pass starts at the last commit ${lastCommit}: ${readFileSync(`${seen}.head`, "utf8")}`);

    // The fresh pass keeps running when the server stops.
    const runNow = (await view()).runs.find((r) => r.id === "login.r1") as RunView;
    const workerPid = runNow.pid as number;
    builderPids.add(workerPid);
    check(workerPid && workerPid !== runBefore.pid, `a fresh worker holds the run: ${runBefore.pid} -> ${workerPid}`);
    const t0 = Date.now();
    const cp = corePid() as number;
    const sampler = setInterval(() => {
      if (process.env.K49_DEBUG) console.log(`${Date.now() - t0}ms core=${alive(cp)} serve=${alive(server!.pid)} worker=${alive(workerPid)} builder=${alive(fresh.session!.pid)}`);
    }, 20);
    await stopServer((process.env.K49_SIG as NodeJS.Signals) || "SIGTERM");
    clearInterval(sampler);
    const line: string[] = [];
    for (let i = 0; i < 8; i++) {
      line.push(`${Date.now() - t0}ms worker=${alive(workerPid)} builder=${alive(fresh.session!.pid)}`);
      await Bun.sleep(500);
    }
    if (process.env.K49_DEBUG) console.log(line.join("\n"));
    check(alive(workerPid), `the worker of the fresh pass is gone after the server stopped: ${line.join("; ")}`);
    check(alive(fresh.session!.pid), `the builder of the fresh pass is gone after the server stopped: ${line.join("; ")}`);
  } else if (scenario === "49.2") {
    const seen = join(work, "seen");
    const target = await project(
      { "01-one.md": ticketText("One"), "02-two.md": ticketText("Two") },
      { test: "true" },
      [
        [edit("wip1.txt", "1\n"), commitStep("wip-1"), { run: `echo 1 > ${seen}.up1` }, { wait: 120000 }, result()],
        [edit("wip2.txt", "2\n"), commitStep("wip-2"), { run: `echo 2 > ${seen}.up2` }, { wait: 120000 }, result()],
        // The fresh pass of the killed ticket.
        [{ run: `git log --format=%s > ${seen}.log; ls > ${seen}.ls; git rev-parse HEAD > ${seen}.head` }, edit("c.txt", "c\n"), { wait: 20000 }, result()],
      ],
    );
    const start = await werk(["run", "login"]);
    check(start.code === 0, `werk run login: ${start.err}${start.out}`);
    const both = await until(async () => {
      const v = await view();
      const a = v.tickets.find((t) => t.id === "login/01");
      const b = v.tickets.find((t) => t.id === "login/02");
      return a?.session && b?.session && existsSync(`${seen}.up1`) && existsSync(`${seen}.up2`) ? { a, b } : undefined;
    }, "both builds to commit and run");
    builderPids.add(both.a.session!.pid);
    builderPids.add(both.b.session!.pid);
    const run = (await view()).runs.find((r) => r.id === "login.r1") as RunView;
    builderPids.add(run.pid as number);
    // The server goes down with no goodbye: its core goes, and the worker of the run is frozen, as on a machine that sleeps, so that the
    // builders it started are not closed with it (a worker that finds no core ends, and its builders end with it).
    const cpid = corePid();
    // The worker is frozen right after the core goes: a stopped process in a group that loses its parent is sent a hang-up.
    if (cpid) try { process.kill(cpid, "SIGKILL"); } catch {}
    if (run.pid) process.kill(run.pid, "SIGSTOP");
    server?.kill("SIGKILL");
    if (process.env.K49_DEBUG) for (let i = 0; i < 12; i++) { console.log(i * 250, "core", cpid ? alive(cpid) : "-", "B", alive(both.b.session!.pid), "A", alive(both.a.session!.pid), "worker", alive(run.pid as number)); await Bun.sleep(250); }
    await until(() => !(cpid && alive(cpid)), "the core to be gone", 20000);
    await Bun.sleep(1500);
    check(alive(both.b.session!.pid), "the second builder is alive while the server is down");
    if (process.env.K49_DEBUG) console.log(`A=${both.a.session!.pid} B=${both.b.session!.pid}`, Bun.spawnSync(["sh", "-c", "/bin/ps -axo pid,ppid,pgid,stat,command | grep -E 'k49|claude|worker' | grep -v grep"]).stdout.toString());
    // One build process dies while the server is down, the other goes on.
    process.kill(both.a.session!.pid, "SIGKILL");
    await until(() => !alive(both.a.session!.pid), "the first builder to be gone", 10000);
    const eventsBefore = boardEvents().length;
    const dbg = (w: string) => { if (process.env.K49_DEBUG) console.log(w, "B", alive(both.b.session!.pid), "worker", alive(run.pid as number), "A", alive(both.a.session!.pid)); };
    dbg("after A kill");
    check(diedEnds().length === 0, "no end with died is written while the server is down");
    await serve();
    dbg("after serve");

    // The killed build ends with died, and its ticket gets a fresh pass from the last commit on its branch.
    if (process.env.K49_POKE) {
      await Bun.sleep(8000);
      console.log("before poke: died ends", diedEnds().length, "B alive", alive(both.b.session!.pid), "worker alive", alive(run.pid as number), "A alive", alive(both.a.session!.pid));
      await ok(["add", "poke", "--title", "Poke", "--why", "w", "--parent", "what", "--actor", "you"]);
    }
    await until(() => (diedEnds().length > 0 ? true : undefined), "the end with died after the start of the server", 30000);
    const ended = diedEnds();
    check(ended.length === 1 && ended[0]?.id === "login/01", `only the killed build ends with died: ${JSON.stringify(ended)}`);
    await until(() => existsSync(`${seen}.head`), "a fresh pass of the killed ticket to start", 40000);
    check(readFileSync(`${seen}.head`, "utf8").trim() === git(target, "rev-parse", "werk-build/login-01"), "the fresh pass starts from the last commit on the branch");
    check(readFileSync(`${seen}.ls`, "utf8").includes("wip1.txt"), `the fresh pass holds the committed work: ${readFileSync(`${seen}.ls`, "utf8")}`);
    // The build whose process runs shows no end and no new pass.
    await Bun.sleep(2000);
    const live = await ticketOf("login/02");
    const after = boardEvents().slice(eventsBefore).filter((e) => e.id === "login/02");
    check(alive(both.b.session!.pid), "the process of the live build is still running");
    check(live.session?.pid === both.b.session!.pid, `the live build keeps its session: ${JSON.stringify(live.session)}`);
    check(!after.some((e) => e.type === "board:pass-ended" || e.type === "board:session-ended" || e.type === "board:build-died" || e.type === "board:build-started"),
      `the live build shows no end and no new pass: ${JSON.stringify(after)}`);
    check(live.passes === both.b.passes, `no new pass of the live build: ${both.b.passes} -> ${live.passes}`);
  } else if (scenario === "49.3" || scenario === "49.4") {
    const stop = scenario === "49.4";
    // Part one: the load is above the processor count. The build ends on git, and the run waits.
    env = { ...baseEnv, WERK_MACHINE_LOAD: "1000" };
    const target = await project({ "01-one.md": ticketText("One") }, { test: "true" }, [reply({ "one.txt": "1\n" }), reply({ "one.txt": "1\n" })]);
    const unlock = lockBranch(target, "login/01");
    const start = await werk(["run", "login"]);
    check(start.code === 0, `werk run login: ${start.err}${start.out}`);
    const waiting = await until(async () => (await view()).runs.find((r) => r.id === "login.r1" && r.waiting), "the board to show the run as waiting for a healthy machine", 90000);
    check(waiting, "the run waits");
    const started = boardEvents().filter((e) => e.type === "board:build-started").length;
    check(started === 1, `one build started: ${started}`);
    if (stop) {
      // The machine stays busy; I stop the run.
      const stopped = await werk(["run", "login", "--stop"]);
      check(stopped.code === 0, `werk run login --stop: ${stopped.err}${stopped.out}`);
      const r = (await view()).runs.find((x) => x.id === "login.r1") as RunView;
      check(!r.waiting, `the board no longer shows the wait: ${JSON.stringify(r)}`);
      check(r.endedAt, `the run is stopped: ${JSON.stringify(r)}`);
      await Bun.sleep(4000);
      const t = await ticketOf("login/01");
      check(t.column !== "building" && !t.session, `the ticket does not build: ${t.column}`);
      check(boardEvents().filter((e) => e.type === "board:build-started").length === 1, "a new build started after the stop");
      const again = (await view()).runs.find((x) => x.id === "login.r1") as RunView;
      check(!again.waiting && again.endedAt, `the run stays stopped with no wait: ${JSON.stringify(again)}`);
    } else {
      // No new build of the ticket starts while the machine is busy, for longer than one look every 30 seconds.
      await Bun.sleep(35000);
      check(boardEvents().filter((e) => e.type === "board:build-started").length === 1, "a new build of the ticket started on a busy machine");
      check((await view()).runs.find((r) => r.id === "login.r1")?.waiting, "the run stopped waiting while the machine is busy");
      await werk(["run", "login", "--stop"]);
      await stopServer();
      unlock();
      // Part two: the machine gets healthy. The load setting of a process cannot fall, so the user's processes stand in for the pressure:
      // they are above 80 percent of the limit while the run waits, and below it after.
      rmSync(join(proj, ".werk", "board.jsonl"), { force: true });
      throw new Error("PART2");
    }
  } else throw new Error(`unknown scenario ${scenario}`);
} catch (e) {
  failure = e;
}
if ((failure as Error | undefined)?.message === "PART2") failure = undefined;
cleanup();
if (failure) {
  console.log(String((failure as Error).stack ?? failure));
  process.exit(1);
}
console.log("ok");
process.exit(0);
