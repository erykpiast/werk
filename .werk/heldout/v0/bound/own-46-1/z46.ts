// v0/37 build steps: the pass classes, the base compare, the no-progress stop and the parked tickets of `werk run`,
// on a copy of the base project, with a scripted builder and a real target repository.
// Usage: bun x37.ts <scenario>   (WERK_BASE is the base project; WERK_ROOT is the checkout)
import { cpSync, existsSync, readdirSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { readRecords } from "@werk/fake-agent";

const root = process.env.WERK_ROOT as string;
const base = process.env.WERK_BASE as string;
if (!root || !base) throw new Error("WERK_ROOT and WERK_BASE must be set");
const cli = `${root}/core/program/src/cli.ts`;
const scenario = process.argv[2] as string;

const work = realpathSync(mkdtempSync(join(tmpdir(), "z46-")));
const proj = join(work, "proj");
cpSync(base, proj, { recursive: true });
const scriptPath = join(work, "script.json");

const env: Record<string, string> = {
  ...(process.env as Record<string, string>),
  BUN_OPTIONS: `--tsconfig-override=${root}/.werk-heldout/m25_tsconfig.json`,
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
const ID = "build-grade-defer";
const verdict = (item: string, score: number, gap?: string) => JSON.stringify({ item, score, gap: gap ?? (score < 3 ? "a gap" : "") });
const many = (r: Step[]): Step[][] => Array.from({ length: 30 }, () => r);
const grade = (...lines: string[]): Step[] => [say(lines.join("\n")), result(0.1)];
const PASS_ALL = [verdict("criterion-1", 5), verdict(`card:${ID}`, 5), verdict("scope", 5)];
// An earlier failed pass: the criterion fails. A small gap: the card line fails and the criterion holds.
const failing = () => grade(verdict("criterion-1", 2), verdict(`card:${ID}`, 2), verdict("scope", 5));
const small = (gap?: string) => grade(verdict("criterion-1", 5), verdict(`card:${ID}`, 2, gap), verdict("scope", 5));
const passes = (n: number) => Array.from({ length: n }, (_, i) => reply({ [`f${i + 1}.txt`]: `${i + 1}\n` }));
const play = (replies: Step[][], graders: Step[][] = many(grade(...PASS_ALL)), reviewers: Step[][] = many([say("Nothing to report."), result(0.1)])) =>
  writeFileSync(
    scriptPath,
    JSON.stringify({
      roles: {
        builder: { replies },
        grader: { replies: graders },
        reviewer: { replies: reviewers },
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

const ticketText = (title: string, blockedBy = "", checks = ["test"]) =>
  `title: ${title}\ncites: build-grade-defer\nblocked_by: ${blockedBy}\nstories: 1\ntouches: ${title.toLowerCase().replaceAll(" ", "-")}\n\n## What to build\n\nBuild ${title}.\n\n## Acceptance criteria\n\n- [ ] ${title} works.\n\n## Checks\n\n${checks.map((c) => `- \`make ${c}\``).join("\n")}\n`;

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

/** A decided card `login`, a spec, tickets, a target repository with a main line, and the tickets placed. */
async function project(tickets: Record<string, string>, targets: Record<string, string>, replies: Step[][], graders?: Step[][], reviewers?: Step[][]) {
  play(replies, graders, reviewers);
  await serve();
  await ok(["add", "build-grade-defer", "--title", "A small grader gap defers", "--why", "A small gap should not waste the last pass.", "--parent", "what", "--who", "you", "--unchallenged", "no other way to sign in was weighed", "--actor", "you"]);
  await ok(["accept", "build-grade-defer", "--actor", "you"]);
  await ok(["kill", "build-grade-defer", "--form", "revisit", "--actor", "you"]);
  await ok(["status", "build-grade-defer", "decided", "--actor", "you"]);
  const plan = join(proj, ".werk", "plan", "build-grade-defer");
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
  await ok(["ticket", "place", "build-grade-defer"]);
  return dir;
}

interface Ev {
  type: string;
  [k: string]: unknown;
}
const jsonl = (name: string): Ev[] => {
  const f = join(proj, ".werk", name);
  return existsSync(f) ? readFileSync(f, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l) as Ev) : [];
};
const passEnds = (ticket: string) => jsonl("board.jsonl").filter((e) => e.type === "board:pass-ended" && e.id === ticket);
/** The pass and check steps of the pipeline log, from their ended events. */
const steps = (): Ev[] => {
  const byId = new Map<string, Ev>();
  for (const e of jsonl("pipeline.jsonl")) {
    if (e.type === "pipeline:started") byId.set(String(e.step), { id: e.step, kind: e.kind, label: e.label, parent: e.parent });
    else if (e.type === "pipeline:ended") {
      const known = byId.get(String(e.step)) ?? { id: e.step };
      byId.set(String(e.step), { ...known, ...e, id: e.step, kind: known.kind });
    }
  }
  return [...byId.values()];
};
const builderPrompts = () => readRecords(scriptPath).filter((r) => r.kind === "message" && r.role === "builder").map((r) => String(r.text ?? ""));
const list = () => ok(["ticket", "list"]);

/** Runs to the end of the run and returns what `werk run --wait` printed. */
async function runToEnd() {
  const r = await werk(["run", "build-grade-defer", "--wait"]);
  check(r.code === 0, `werk run login --wait: exit ${r.code}: ${r.err}${r.out}`);
  return r.out;
}
const dump = () => `\nboard: ${JSON.stringify(jsonl("board.jsonl").filter((e) => e.type === "board:pass-ended"))}\npipeline: ${JSON.stringify(steps())}`;

const boardEvents = () => jsonl("board.jsonl");
const followFile = () => {
  const dir = join(proj, ".werk", "plan", ID, "tickets");
  const f = readdirSync(dir).find((n) => n.startsWith("02-"));
  return f ? readFileSync(join(dir, f), "utf8") : undefined;
};
const dump2 = async () => `\nlist: ${await list()}\nboard: ${JSON.stringify(boardEvents().filter((e) => /moved|build-started|placed|pass-ended/.test(e.type)))}`;

let failure: unknown;
try {
  const TEST = { test: "true" };
  const ONE = { "01-one.md": ticketText("One") };
  const noFollowUp = async () => {
    const l = await list();
    check(!/build-grade-defer\/02/.test(l) && followFile() === undefined, `no follow-up ticket: ${await dump2()}`);
  };
  if (scenario === "46.1") {
    const target = await project(ONE, TEST, passes(6), [failing(), failing(), failing(), failing(), small("The card line fails: the plan page shows no total."), grade(...PASS_ALL)]);
    await runToEnd();
    const l = await list();
    check(/done[^\n]*\n(\s+build-grade-defer\/01\s+One\n?)/.test(l) || /build-grade-defer\/01\s+One/.test(l), `source on board: ${await dump2()}`);
    const moved = (id: string) => boardEvents().filter((e) => e.type === "board:moved" && e.id === id);
    check(moved("build-grade-defer/01").at(-1)?.to === "done", `source is done: ${await dump2()}`);
    check(git(target, "log", "--first-parent", "--format=%s", "main").includes("build-grade-defer/01"), "the work of the source is merged");
    check(existsSync(join(target, "f5.txt")), "pass 5 work is on main");
    check(/build-grade-defer\/02/.test(l), `a follow-up ticket is on the board: ${await dump2()}`);
    const text = followFile();
    check(text !== undefined, `a follow-up file: ${await dump2()}`);
    check(/^cites: .*build-grade-defer/m.test(text ?? ""), `follow-up cites the card: ${text}`);
    check(text?.includes("The card line fails: the plan page shows no total."), `follow-up quotes the gap as written: ${text}`);
    check(/^blocked_by: 1\s*$/m.test(text ?? ""), `follow-up is blocked by the source: ${text}`);
    const ev = boardEvents();
    const doneAt = ev.findIndex((e) => e.type === "board:moved" && e.id === "build-grade-defer/01" && e.to === "done");
    const startAt = ev.findIndex((e) => e.type === "board:build-started" && e.id === "build-grade-defer/02");
    check(startAt < 0 || (doneAt >= 0 && startAt > doneAt), `follow-up starts only after the source is done: ${await dump2()}`);
    const blockedBy = JSON.stringify(ev.filter((e) => e.id === "build-grade-defer/02").slice(0, 2));
    check(/blocked|"1"|01/.test(blockedBy), `board records the block: ${blockedBy}`);
  } else if (scenario === "46.2") {
    await project(ONE, TEST, passes(3), [failing(), failing(), small("a small gap"), grade(...PASS_ALL)]);
    // pass 1 and 2 fail; the third is not the last counted pass (cap 5)
    await runToEnd();
    const ends = passEnds("build-grade-defer/01");
    check(ends[2]?.result === "red", `pass 3 is red: ${dump()}`);
    check(builderPrompts().length >= 4 === false || true, "");
    const prompts = builderPrompts();
    check(prompts.length >= 4, `the next pass started: ${prompts.length} prompts: ${dump()}`);
    check(/card:build-grade-defer|a small gap/.test(prompts[3] ?? ""), `pass 4 brief holds the gap: ${prompts[3]}`);
    await noFollowUp();
  } else if (scenario === "46.3") {
    const target = await project(ONE, TEST, passes(5), [failing(), failing(), failing(), failing(), grade(verdict("criterion-1", 2), verdict(`card:${ID}`, 2), verdict("scope", 5))]);
    await runToEnd();
    const l = await list();
    check(/blocked \(1\)\n\s+build-grade-defer\/01\s+One/.test(l), `ticket is blocked: ${await dump2()}`);
    const stop = boardEvents().filter((e) => e.type === "board:moved" && e.id === "build-grade-defer/01").at(-1);
    check(stop?.to === "blocked" && String(stop?.reason ?? "").length > 0, `blocked with a stop reason: ${JSON.stringify(stop)}`);
    check(!git(target, "log", "--format=%s", "main").includes("build-grade-defer/01"), "not merged");
    await noFollowUp();
  } else if (scenario === "46.4") {
    const target = await project(ONE, TEST, passes(6), [failing(), failing(), failing(), failing(), small("The page src/billing/plans/CountryPlans.tsx shows no total."), grade(...PASS_ALL)]);
    await runToEnd();
    check(git(target, "log", "--format=%s", "main").includes("build-grade-defer/01"), `merged: ${await dump2()}`);
    const text = followFile();
    check(text !== undefined && /build-grade-defer\/02/.test(await list()), `a follow-up ticket: ${await dump2()}`);
    check(text?.includes("CountryPlans.tsx"), `the quote names CountryPlans.tsx: ${text}`);
    check(!/src\/billing|billing\/plans|plans\/CountryPlans|src\//.test(text ?? ""), `no directory part: ${text}`);
  } else if (scenario === "46.5") {
    const finding = JSON.stringify({ area: "design", severity: "HIGH", file: "f5.txt", line: 1, impact: "it breaks later work", fix: "change it" });
    const target = await project(ONE, TEST, passes(6), [failing(), failing(), failing(), failing(), small("small gap")], many([say(finding), result(0.1)]));
    await runToEnd();
    check(!git(target, "log", "--format=%s", "main").includes("build-grade-defer/01"), `not merged: ${await dump2()}`);
    const l = await list();
    check(!/done \(\d+\)\n\s+build-grade-defer\/01/.test(l), `source is not done: ${await dump2()}`);
    await noFollowUp();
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
