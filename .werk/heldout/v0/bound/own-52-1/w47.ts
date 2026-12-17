// v0/47 money-line and run-budget steps: a real run (`werk run --wait`) on a copy of the base project, with a scripted builder and a real target repository.
// Usage: bun w47.ts <scenario>   (WERK_BASE is the base project; WERK_ROOT is the checkout)
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

const root = process.env.WERK_ROOT as string;
const base = process.env.WERK_BASE as string;
if (!root || !base) throw new Error("WERK_ROOT and WERK_BASE must be set");
const cli = `${root}/core/program/src/cli.ts`;
const scenario = process.argv[2] as string;
const here = `${root}/.werk-heldout`;

const work = realpathSync(mkdtempSync(join(tmpdir(), "w47-")));
const proj = join(work, "proj");
cpSync(base, proj, { recursive: true });
const scriptPath = join(work, "script.json");

const env: Record<string, string> = {
  ...(process.env as Record<string, string>),
  BUN_OPTIONS: `--tsconfig-override=${here}/m25_tsconfig.json`,
  PATH: [`${here}/w47-bin`, ...(process.env.PATH ?? "").split(delimiter)].join(delimiter),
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
/** One builder reply: the files it writes, then the end of its turn at this cost. */
const reply = (files: Record<string, string>, usd: number): Step[] => [...Object.entries(files).map(([p, c]) => edit(p, c)), result(usd)];
const verdict = (item: string, score: number) => JSON.stringify({ item, score, gap: score < 3 ? "a gap" : "" });
const many = (r: Step[]): Step[][] => Array.from({ length: 40 }, () => r);
const play = (builder: Step[][]) =>
  writeFileSync(
    scriptPath,
    JSON.stringify({
      roles: {
        builder: { replies: builder },
        grader: { replies: many([say(["criterion-1", "card:app", "scope"].map((i) => verdict(i, 5)).join("\n")), result(0.1)]) },
        reviewer: { replies: many([say("Nothing to report."), result(0.1)]) },
        "visual-judge": { replies: many([say("Nothing to report."), result(0.1)]) },
      },
    }),
  );

const git = (cwd: string, ...args: string[]) =>
  Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, stdout: "pipe", stderr: "pipe" }).stdout.toString().trim();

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
function check(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`FAIL: ${msg}`);
}

/** A ticket file: a title, the numbers it waits for, and the module it touches. */
const ticketText = (title: string, blockedBy: number[], touches: string) =>
  `title: ${title}\ncites: app\nblocked_by: ${blockedBy.join(", ")}\nstories: 1\ntouches: ${touches}\n\n## What to build\n\nBuild ${title}.\n\n## Acceptance criteria\n\n- [ ] ${title} works.\n\n## Checks\n\n- \`make test\`\n`;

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

/** A decided card `app`, the given tickets (file name to text), a target repository whose `make test` is the given recipe, and the tickets placed. */
async function project(tickets: Record<string, string>, builder: Step[][], recipe: string) {
  play(builder);
  await serve();
  await ok(["add", "app", "--title", "App", "--why", "People use the app.", "--parent", "what", "--who", "you", "--unchallenged", "no other way was weighed", "--actor", "you"]);
  await ok(["accept", "app", "--actor", "you"]);
  await ok(["kill", "app", "--form", "revisit", "--actor", "you"]);
  await ok(["status", "app", "decided", "--actor", "you"]);
  const plan = join(proj, ".werk", "plan", "app");
  mkdirSync(join(plan, "tickets"), { recursive: true });
  for (const [name, text] of Object.entries(tickets)) writeFileSync(join(plan, "tickets", name), text);
  writeFileSync(join(plan, "spec.md"), "## User stories\n\n1. As a person, I want it.\n");
  const dir = join(work, "target");
  mkdirSync(dir);
  git(dir, "init", "-q", "-b", "main");
  writeFileSync(join(dir, "Makefile"), `test:\n\t@${recipe}\n`);
  writeFileSync(join(dir, "README"), "target\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "start");
  await ok(["target", dir]);
  await ok(["ticket", "place", "app"]);
  return dir;
}

interface Ev {
  type: string;
  [k: string]: unknown;
}
const readLines = (file: string): Ev[] =>
  existsSync(file) ? readFileSync(file, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l) as Ev) : [];
const board = (): Ev[] => readLines(join(proj, ".werk", "board.jsonl"));
const passes = (id: string) => board().filter((e) => e.type === "board:pass-ended" && e.id === id);
const flags = (id: string) => board().filter((e) => e.type === "board:over-budget" && e.id === id);
/** The column a ticket ends in, from the last move that names it. */
const columnOf = (id: string): string | undefined => board().filter((e) => e.type === "board:moved" && e.id === id).at(-1)?.to as string | undefined;
const lastReason = (id: string): string => String(board().filter((e) => e.type === "board:moved" && e.id === id).at(-1)?.reason ?? "");
const ended = () => board().filter((e) => e.type === "board:run-ended");
/** The board as `werk ticket list` shows it: each ticket id to its column and the text after its title. */
async function columns(): Promise<Map<string, { column: string; text: string }>> {
  const map = new Map<string, { column: string; text: string }>();
  let column = "";
  for (const line of (await ok(["ticket", "list"])).split("\n")) {
    const head = /^([a-z]+) \(\d+\)$/.exec(line);
    if (head) column = head[1] as string;
    else if (/^\s+app\/\d+/.test(line)) map.set(line.trim().split(/\s+/)[0] as string, { column, text: line.trim() });
  }
  return map;
}
const dump = () => `board events:\n${board().filter((e) => /moved|pass-ended|over-budget|budget-spent|run-ended/.test(e.type)).map((e) => JSON.stringify({ ...e, digest: e.digest ? "…" : undefined })).join("\n")}`;

/** `ok` for the check that passes unless the file bad.txt says bad. */
const RECIPE = "! grep -qs bad bad.txt";

let failure: unknown;
const sum = (id: string) => passes(id).reduce((n, e) => n + Number(e.cost ?? 0), 0);
const runEnded = () => {
  const e = ended();
  check(e.length === 1, `the run did not end once: ${e.length}\n${dump()}`);
  return String(e[0]?.digest ?? "");
};
/** G2 opens on the digest: `werk gate <run>` shows the gate of the run as open, with the digest. */
const gateOpen = async (): Promise<string> => {
  const run = String(board().find((e) => e.type === "board:run-ended")?.run ?? "");
  check(run !== "", "no run ended");
  const out = await ok(["gate", run]);
  console.log(out.split("\n").slice(0, 3).join("\n"));
  check(/open/i.test(out) && !/approved/i.test(out.split("\n")[0] ?? ""), `gate of ${run}:\n${out}`);
  return out;
};
try {
  if (scenario === "47.1") {
    // A and B go green; T (touches t) waits for B; U waits for T; V waits for B and shares T's module, so T builds first and V after it parks.
    await project(
      {
        "01-a.md": ticketText("A", [], "a"),
        "02-b.md": ticketText("B", [1], "b"),
        "03-t.md": ticketText("T", [2], "t"),
        "04-u.md": ticketText("U", [3], "u"),
        "05-v.md": ticketText("V", [2], "t"),
      },
      [reply({ "a.txt": "a\n" }, 1), reply({ "b.txt": "b\n" }, 1), reply({ "bad.txt": "bad 1\n" }, 35), reply({ "bad.txt": "bad 2\n" }, 35), reply({ "v.txt": "v\n" }, 1)],
      RECIPE,
    );
    const ran = await werk(["run", "app", "--wait"]);
    check(ran.code === 0, `run exit ${ran.code}: ${ran.err}${ran.out}`);
    check(passes("app/03").length === 2, `T passes ${passes("app/03").length}\n${dump()}`);
    check(Math.abs(sum("app/03") - 70) < 1e-6, `T total ${sum("app/03")}`);
    check(/money ceiling/.test(lastReason("app/03")), `T move reason: ${lastReason("app/03")}`);
    const col = await columns();
    check(col.get("app/03")?.column === "blocked" && /money ceiling/.test(col.get("app/03")?.text ?? ""), `T on the board: ${JSON.stringify(col.get("app/03"))}`);
    check(col.get("app/04")?.column === "blocked" && /waits for app\/03/.test(col.get("app/04")?.text ?? ""), `U on the board: ${JSON.stringify(col.get("app/04"))}`);
    check(passes("app/04").length === 0, "U was built although T is parked");
    check(col.get("app/05")?.column === "done", `V on the board: ${JSON.stringify(col.get("app/05"))}`);
    check(col.get("app/01")?.column === "done" && col.get("app/02")?.column === "done", "A or B is not done");
    runEnded();
  } else if (scenario === "47.2") {
    // Five tickets go green at 10 dollars each (median 10, flag line 30). T waits for them, costs 35 on a red pass, then goes green.
    const tickets: Record<string, string> = {};
    const replies: Step[][] = [];
    for (let i = 1; i <= 5; i++) {
      tickets[`0${i}-g${i}.md`] = ticketText(`G${i}`, i === 1 ? [] : [i - 1], `g${i}`);
      replies.push(reply({ [`g${i}.txt`]: `${i}\n` }, 10));
    }
    tickets["06-t.md"] = ticketText("T", [5], "t");
    replies.push(reply({ "bad.txt": "bad\n" }, 35), reply({ "bad.txt": "fine\n" }, 1));
    await project(tickets, replies, RECIPE);
    const ran = await werk(["run", "app", "--wait"]);
    check(ran.code === 0, `run exit ${ran.code}: ${ran.err}${ran.out}`);
    const t = "app/06";
    check(passes(t).length === 2, `T passes ${passes(t).length}\n${dump()}`);
    check(Math.abs(sum(t) - 36) < 1e-6, `T total ${sum(t)}`);
    const f = flags(t);
    check(f.length === 1 && Number(f[0]?.total) === 35 && Number(f[0]?.line) === 30, `over-budget events of T: ${JSON.stringify(f)}`);
    const first = board().findIndex((e) => e.type === "board:over-budget" && e.id === t);
    const second = board().findIndex((e) => e.type === "board:pass-ended" && e.id === t && e.pass === 2);
    check(first >= 0 && second > first, "the second pass did not follow the flag");
    check(!board().some((e) => e.type === "board:moved" && e.id === t && e.to === "blocked"), `T was parked\n${dump()}`);
    const col = await columns();
    check(col.get(t)?.column === "done", `T on the board: ${JSON.stringify(col.get(t))}`);
    const digest = runEnded();
    check(/tickets over the money flag line: 1, 1 of them went green/.test(digest), `digest:\n${digest}`);
    check(/tickets over the money flag line: 1, 1 of them went green/.test(ran.out), `run output:\n${ran.out}`);
    await gateOpen();
  } else if (scenario === "47.3") {
    // Two green tickets: the early flag line of 20 dollars and a stop line of about 67 dollars.
    await project(
      {
        "01-a.md": ticketText("A", [], "a"),
        "02-b.md": ticketText("B", [1], "b"),
        "03-t.md": ticketText("T", [2], "t"),
      },
      [reply({ "a.txt": "a\n" }, 1), reply({ "b.txt": "b\n" }, 1), reply({ "bad.txt": "bad 1\n" }, 25), reply({ "bad.txt": "bad 2\n" }, 45)],
      RECIPE,
    );
    const ran = await werk(["run", "app", "--wait"]);
    check(ran.code === 0, `run exit ${ran.code}: ${ran.err}${ran.out}`);
    const t = "app/03";
    const ev = board();
    const flagAt = ev.findIndex((e) => e.type === "board:over-budget" && e.id === t);
    const f = flags(t);
    check(f.length === 1 && Number(f[0]?.total) === 25 && Number(f[0]?.line) === 20, `over-budget events of T: ${JSON.stringify(f)}\n${dump()}`);
    const pass1 = ev.findIndex((e) => e.type === "board:pass-ended" && e.id === t && e.pass === 1);
    const pass2 = ev.findIndex((e) => e.type === "board:pass-ended" && e.id === t && e.pass === 2);
    const parked = ev.findIndex((e) => e.type === "board:moved" && e.id === t && e.to === "blocked");
    check(pass1 >= 0 && flagAt > pass1, "the flag did not follow the first pass");
    check(pass2 > flagAt, `the build did not go on to a second pass\n${dump()}`);
    check(parked > pass2, "T was parked before its second pass or never");
    check(!ev.slice(0, pass2).some((e) => e.type === "board:moved" && e.id === t && e.to === "blocked"), "T was parked at 25 dollars");
    check(Math.abs(sum(t) - 70) < 1e-6, `T total ${sum(t)}`);
    check(/money ceiling/.test(lastReason(t)), `T reason: ${lastReason(t)}`);
    runEnded();
  } else if (scenario === "47.4") {
    // P and Q build at once (touches p, q). R, S and W are ready but share both modules, so none starts while P or Q builds.
    // One of the two builds costs 60 dollars on its pass, so the run is past its budget of 50 before the next build could start.
    await project(
      {
        "01-p.md": ticketText("P", [], "p"),
        "02-q.md": ticketText("Q", [], "q"),
        "03-r.md": ticketText("R", [], "p, q"),
        "04-s.md": ticketText("S", [], "p, q"),
        "05-w.md": ticketText("W", [], "p, q"),
      },
      [reply({ "one.txt": "1\n" }, 60), reply({ "two.txt": "2\n" }, 1), reply({ "three.txt": "3\n" }, 1), reply({ "four.txt": "4\n" }, 1), reply({ "five.txt": "5\n" }, 1)],
      RECIPE,
    );
    const before = await columns();
    check([...before.values()].filter((v) => v.column === "ready").length === 5, `before the run: ${JSON.stringify([...before])}`);
    const ran = await werk(["run", "app", "--budget", "50", "--wait"]);
    check(ran.code === 0, `run exit ${ran.code}: ${ran.err}${ran.out}`);
    const col = await columns();
    for (const id of ["app/01", "app/02"]) check(col.get(id)?.column === "done", `${id} on the board: ${JSON.stringify(col.get(id))}`);
    for (const id of ["app/03", "app/04", "app/05"]) {
      check(col.get(id)?.column === "ready", `${id} on the board: ${JSON.stringify(col.get(id))}`);
      check(!board().some((e) => e.type === "board:build-started" && e.id === id), `${id} started a build\n${dump()}`);
    }
    const files = git(join(work, "target"), "ls-tree", "--name-only", "main");
    check(/one\.txt/.test(files) && /two\.txt/.test(files), `the target main line holds: ${files}`);
    check(!/three|four|five/.test(files), `a later ticket merged: ${files}`);
    const digest = runEnded();
    for (const text of [digest, ran.out]) {
      check(/Run budget/.test(text) && /\$50\.00/.test(text), `the digest does not name the budget:\n${text}`);
      for (const id of ["app/03", "app/04", "app/05"]) check(text.includes(id), `the digest does not list ${id}:\n${text}`);
      check(/Tickets not built/.test(text), `no Tickets not built section:\n${text}`);
    }
    await gateOpen();
  } else throw new Error(`unknown scenario ${scenario}`);
} catch (e) {
  failure = e;
}
server?.kill();
rmSync(work, { recursive: true, force: true });
if (failure) {
  console.log(String((failure as Error).stack ?? failure));
  process.exit(1);
}
console.log("ok");
process.exit(0);
