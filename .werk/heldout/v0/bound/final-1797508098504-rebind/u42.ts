// v0/42 steps: the ticket watch, on copies of the base project. Usage: bun u42.ts <scenario>   (WERK_BASE is the base project; WERK_ROOT is the checkout)
import { appendFileSync, cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = process.env.WERK_ROOT as string;
const base = process.env.WERK_BASE as string;
if (!root || !base) throw new Error("WERK_ROOT and WERK_BASE must be set");
const cli = `${root}/core/program/src/cli.ts`;
const scenario = process.argv[2] as string;
const work = realpathSync(mkdtempSync(join(tmpdir(), "u42-")));
const env: Record<string, string> = {
  ...(process.env as Record<string, string>),
  BUN_OPTIONS: `--tsconfig-override=${root}/.werk-heldout/m25_tsconfig.json`,
};
delete env.WERK_SESSION;
const at = "2026-01-01T00:00:00Z";

function check(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`FAIL: ${msg}`);
}

class Project {
  dir: string;
  server: ReturnType<typeof Bun.spawn> | undefined;
  constructor(name: string) {
    this.dir = join(work, name);
    cpSync(base, this.dir, { recursive: true });
  }
  async werk(args: string[]) {
    const p = Bun.spawn([process.execPath, cli, ...args], { cwd: this.dir, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
    const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
    return { out, err: err.replace(/^Internal error: directory mismatch.*\n/gm, ""), code };
  }
  async ok(args: string[]) {
    const r = await this.werk(args);
    if (r.code !== 0) throw new Error(`FAIL: werk ${args.join(" ")} exit ${r.code}: ${r.err}${r.out}`);
    return r.out;
  }
  async serve() {
    this.server = Bun.spawn([process.execPath, cli, "serve"], { cwd: this.dir, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
    const reader = (this.server.stdout as ReadableStream<Uint8Array>).getReader();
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
    void new Response(this.server.stderr as ReadableStream).text();
  }
  async stop() {
    const f = join(this.dir, ".werk", "core.json");
    let cpid = 0;
    try {
      cpid = Number(/"pid":(\d+)/.exec(readFileSync(f, "utf8"))?.[1] ?? 0);
    } catch {}
    if (cpid) try { process.kill(cpid, "SIGTERM"); } catch {}
    this.server?.kill("SIGTERM");
    await this.server?.exited;
    this.server = undefined;
    for (let i = 0; cpid && i < 100; i++) {
      try { process.kill(cpid, 0); } catch { break; }
      await Bun.sleep(100);
    }
  }
  get logFile() { return join(this.dir, ".werk", "log.jsonl"); }
  get boardFile() { return join(this.dir, ".werk", "board.jsonl"); }
  lines(file: string): Record<string, unknown>[] {
    return existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
  }
  marks() { return this.lines(this.boardFile).filter((e) => e.type === "board:marked"); }
  list() { return this.ok(["ticket", "list"]); }
  append(file: string, ...events: object[]) { appendFileSync(file, events.map((e) => `${JSON.stringify(e)}\n`).join("")); }
  /** A decided card app-login, a ticket app-login/01 citing it, placed in ready. The server is stopped when it returns. */
  async withTicket() {
    await this.serve();
    await this.ok(["add", "app-login", "--title", "Login", "--why", "People sign in.", "--parent", "what", "--who", "you", "--unchallenged", "no other way weighed", "--actor", "you"]);
    await this.ok(["accept", "app-login", "--actor", "you"]);
    await this.ok(["kill", "app-login", "--form", "revisit", "--actor", "you"]);
    await this.ok(["status", "app-login", "decided", "--actor", "you"]);
    const plan = join(this.dir, ".werk", "plan", "app-login");
    mkdirSync(join(plan, "tickets"), { recursive: true });
    writeFileSync(join(plan, "tickets", "01-login.md"), `title: Login form\ncites: app-login\nblocked_by: \nstories: 1\ntouches: login\n\n## What to build\n\nBuild it.\n\n## Acceptance criteria\n\n- [ ] It works.\n\n## Checks\n\n- \`make test\`\n`);
    writeFileSync(join(plan, "spec.md"), "## User stories\n\n1. As a person, I want to sign in.\n");
    await this.ok(["ticket", "place", "app-login"]);
    check((await this.list()).includes("ready (1)\n  app-login/01"), "ticket is ready after place");
  }
}

const retitled = { type: "map:retitled", at, actor: "t", id: "app-login", title: "A new title" };
const cleanup: Project[] = [];
let failure: unknown;
try {
  if (scenario === "42.1") {
    const p = new Project("a"); cleanup.push(p);
    await p.withTicket();
    await p.stop();
    p.append(p.logFile, retitled);
    await p.serve();
    const list = await p.list();
    check(/blocked \(1\)\n  app-login\/01/.test(list), `ticket in blocked column: ${list}`);
    const line = list.split("\n").find((l) => l.includes("app-login/01") && l.includes("—")) ?? "";
    check(line.includes("#app-login") && /retitled|title/i.test(line), `reason names card and title change: ${list}`);
    const marks = p.marks();
    check(marks.length === 1, `one blocking event: ${marks.length}`);
    const log = marks[0]?.log as { path: string; events: number; cards: number };
    const events = p.lines(p.logFile);
    // The map holds the two top cards, what and how, beside the cards the log adds.
    await p.ok(["show", "what"]);
    await p.ok(["show", "how"]);
    const cards = 2 + events.filter((e) => e.type === "map:node-added" && e.kind === "card").length;
    check(log && realpathSync(log.path) === realpathSync(p.logFile), `log path: ${JSON.stringify(log)}`);
    check(log.events === events.length, `event count ${log.events} vs ${events.length}`);
    check(log.cards === cards, `card count ${log.cards} vs ${cards}`);
    await p.stop();
    await p.serve();
    await p.list();
    check(p.marks().length === 1, `no second move to blocked: ${p.marks().length}`);
  } else if (scenario === "42.2") {
    const p = new Project("a"); cleanup.push(p);
    await p.withTicket();
    await p.ok(["say", "app-login", "a note on the card"]);
    const list = await p.list();
    check(list.includes("ready (1)\n  app-login/01"), `still ready: ${list}`);
    check(p.marks().length === 0, "no blocking event");
  } else if (scenario === "42.3") {
    const p = new Project("a"); cleanup.push(p);
    await p.withTicket();
    p.append(p.boardFile, { type: "board:run-started", at, actor: "loop", run: "app-login-r1", subtree: "app-login", pid: process.pid, commit: "abc" });
    await p.ok(["reopen", "app-login", "--reason", "invalidated", "--why", "wrong"]);
    await p.ok(["say", "app-login", "during the run"]);
    const during = await p.list();
    check(during.includes("ready (1)\n  app-login/01") && !during.includes("—"), `ready, no reason during the run: ${during}`);
    check(p.marks().length === 0, "no mark during the run");
    p.append(p.boardFile, { type: "board:run-ended", at, actor: "loop", run: "app-login-r1", digest: "d" });
    await p.ok(["say", "app-login", "after the run"]);
    const after = await p.list();
    check(/blocked \(1\)\n  app-login\/01/.test(after), `blocked after the run: ${after}`);
    const line = after.split("\n").find((l) => l.includes("app-login/01") && l.includes("—")) ?? "";
    check(line.includes("#app-login") && /reopened/.test(line), `reason names card and reopen: ${after}`);
  } else if (scenario === "42.4") {
    const p = new Project("a"); cleanup.push(p);
    await p.withTicket();
    await p.stop();
    p.append(p.logFile, retitled);
    await p.serve();
    const before = await p.list();
    check(/blocked \(1\)\n  app-login\/01/.test(before), `blocked first: ${before}`);
    const moved = await p.werk(["ticket", "move", "app-login/01", "ready", "--reason", "looks fine"]);
    check(moved.code !== 0, `move refused, exit ${moved.code}: ${moved.out}`);
    const after = await p.list();
    check(/blocked \(1\)\n  app-login\/01/.test(after) && after.includes("—"), `still blocked with reason: ${after}`);
  } else if (scenario === "42.5") {
    const a = new Project("a"); cleanup.push(a);
    const b = new Project("b"); cleanup.push(b);
    await a.withTicket();
    await b.serve();
    await b.ok(["add", "app-login", "--title", "Login", "--why", "People sign in.", "--parent", "what", "--who", "you", "--unchallenged", "none", "--actor", "you"]);
    await b.ok(["accept", "app-login", "--actor", "you"]);
    await b.ok(["retitle", "app-login", "A different title"]);
    check(b.lines(b.logFile).some((e) => e.type === "map:retitled" && e.id === "app-login"), "project B logged the retitle");
    await a.ok(["say", "app-login", "touch project A so its watch runs"]);
    const list = await a.list();
    check(list.includes("ready (1)\n  app-login/01"), `A still ready: ${list}`);
    check(a.marks().length === 0, "A shows no blocking event");
    check(!a.lines(a.logFile).some((e) => e.type === "map:retitled"), "A's log holds no retitle");
  } else throw new Error(`unknown scenario ${scenario}`);
  console.log(`PASS ${scenario}`);
} catch (e) {
  failure = e;
}
for (const p of cleanup) await p.stop().catch(() => {});
rmSync(work, { recursive: true, force: true });
if (failure) {
  console.error(String((failure as Error).message ?? failure));
  process.exit(1);
}
