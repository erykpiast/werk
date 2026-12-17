// v0/36 steps: a build run on a copy of the base project, with the checkout's fake agent as builder, grader,
// reviewer and visual judge. Every scenario starts the checkout's own command line from the checkout root.
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { call } from "../core/program/src/wire-client.ts";

const root = process.env.WERK_ROOT as string;
const work = realpathSync(process.env.WERK_WORK as string);
const scenario = process.argv[2] as string;
const cli = `${root}/core/program/src/cli.ts`;
const scratch = realpathSync(mkdtempSync(join(tmpdir(), "g36-")));
const scriptPath = join(scratch, "script.json");
const env: Record<string, string> = {
  ...(process.env as Record<string, string>),
  PATH: [`${root}/testing/fake-agent/bin`, ...(process.env.PATH ?? "").split(delimiter)].join(delimiter),
  WERK_FAKE_SCRIPT: scriptPath,
  WERK_TREE_PORT_FIRST: process.env.WERK_PORT_FIRST ?? "41000",
  WERK_TREE_PORT_LAST: process.env.WERK_PORT_LAST ?? "41099",
  WERK_TREE_PORT_SIZE: "10",
  WERK_TREE_PORTS_DIR: join(scratch, "ports"),
  GIT_AUTHOR_NAME: "g36",
  GIT_AUTHOR_EMAIL: "g36@example.com",
  GIT_COMMITTER_NAME: "g36",
  GIT_COMMITTER_EMAIL: "g36@example.com",
};

function check(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`FAIL: ${msg}`);
}
async function werk(...args: string[]) {
  const p = Bun.spawn([process.execPath, cli, ...args], { cwd: work, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { out, err, code };
}
const git = (cwd: string, ...args: string[]) =>
  Bun.spawnSync(["git", ...args], { cwd, env, stdout: "pipe", stderr: "pipe" }).stdout.toString().trim();

// --- the fake agent's replies
type Step = Record<string, unknown>;
const result = (usd = 0.25): Step => ({ event: { type: "result", subtype: "success", is_error: false, total_cost_usd: usd, duration_ms: 10 } });
const say = (text: string): Step => ({ event: { type: "assistant", message: { id: "m1", content: [{ type: "text", text }] } } });
const build = (files: Record<string, string>): Step[] => [
  ...Object.entries(files).map(([path, content]) => ({ edit: { path, content } })),
  result(),
];
const verdict = (item: string) => JSON.stringify({ item, score: 5, gap: "" });
const passAll = (): Step[] => [say(["criterion-1", "card:app", "scope"].map(verdict).join("\n")), result(0.1)];
const finding = (severity: string, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ area: "tests", severity, file: "a.txt", line: 7, impact: "it breaks later work", fix: "change it", ...extra });
const found = (...lines: string[]): Step[] => [say(lines.join("\n")), result(0.1)];
const quiet = (): Step[] => found("Nothing to report.");
const many = (reply: () => Step[]) => Array.from({ length: 20 }, reply);

// --- the project: a decided card "app", one placed ticket, a target repository
const at = "2026-01-01T00:00:00Z";
const decided = (id: string, parent: string) =>
  [
    { type: "map:node-added", at, actor: "t", id, kind: "card", title: id, why: "w", body: "", status: "open", who: "me", parent, whyNot: "", url: "", finding: "", noBasis: "", unchallenged: "", obligation: "" },
    { type: "map:accepted", at, actor: "t", id },
    { type: "map:kill-added", at, actor: "t", id, form: "revisit", source: "", metric: "", threshold: "", window: "", minSample: 0, text: "", reason: "", reviewDate: "", fallback: "" },
    { type: "map:status-set", at, actor: "t", id, status: "decided" },
  ].map((e) => `${JSON.stringify(e)}\n`).join("");
const ticketText = (checks: string[]) =>
  `title: One\ncites: app\nblocked_by: \nstories: 1\ntouches: one\n\n## What to build\n\nBuild One.\n\n## Acceptance criteria\n\n- [ ] One works.\n\n## Checks\n\n${checks.map((c) => `- \`make ${c}\``).join("\n")}\n`;

interface Setup {
  targets: Record<string, string>;
  checks: string[];
  builders: Step[][];
  reviewers?: Step[][];
  judges?: Step[][];
}
async function open(s: Setup) {
  writeFileSync(
    scriptPath,
    JSON.stringify({
      roles: {
        builder: { replies: s.builders },
        grader: { replies: many(passAll) },
        reviewer: { replies: s.reviewers ?? many(quiet) },
        "visual-judge": { replies: s.judges ?? many(quiet) },
      },
    }),
  );
  appendFileSync(join(work, ".werk", "log.jsonl"), decided("app", "what"));
  const plan = join(work, ".werk", "plan", "app");
  mkdirSync(join(plan, "tickets"), { recursive: true });
  writeFileSync(join(plan, "tickets", "01-one.md"), ticketText(s.checks));
  writeFileSync(join(plan, "spec.md"), "## User stories\n\n1. As a person, I want it.\n");
  const target = join(scratch, "target");
  mkdirSync(target);
  git(target, "init", "-q", "-b", "main");
  writeFileSync(join(target, "Makefile"), Object.entries(s.targets).map(([n, r]) => `${n}:\n\t@${r}\n`).join("\n"));
  writeFileSync(join(target, "README"), "target\n");
  git(target, "add", "-A");
  git(target, "-c", "user.name=g36", "-c", "user.email=g36@example.com", "commit", "-q", "-m", "start");
  const server = Bun.spawn([process.execPath, cli, "serve"], { cwd: work, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const reader = server.stdout.getReader();
  let seen = "";
  let url = "";
  while (!url) {
    const { value, done } = await reader.read();
    if (done) throw new Error(`serve ended: ${seen}`);
    seen += new TextDecoder().decode(value);
    url = /serving .* at (http:\/\/\S+)/.exec(seen)?.[1] ?? "";
  }
  const ok = async (what: string, ...args: string[]) => {
    const r = await werk(...args);
    if (r.code !== 0) throw new Error(`${what} failed: ${r.out}${r.err}`);
  };
  await ok("target", "target", target);
  await ok("place", "ticket", "place", "app");
  const run = await werk("run", "app", "--wait");
  return { server, url, run, target };
}

// --- reading the outcome
interface Rec { kind: string; role: string; text?: string }
const records = (): Rec[] =>
  existsSync(`${scriptPath}.launches.jsonl`)
    ? readFileSync(`${scriptPath}.launches.jsonl`, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l))
    : [];
const prompts = (role: string) => records().filter((r) => r.kind === "message" && r.role === role).map((r) => r.text ?? "");
const launches = (role: string) => records().filter((r) => r.kind === "launch" && r.role === role);
const detail = (path: string | undefined) => (path ? readFileSync(join(work, ".werk", path), "utf8") : "");

let server: { kill: () => void } | undefined;
let failure: unknown;
try {
  if (scenario === "36.1") {
    const o = await open({
      targets: { test: "true" },
      checks: ["test"],
      builders: [build({ "a.txt": "1\n" }), build({ "b.txt": "2\n" })],
      reviewers: [
        found(finding("HIGH", { area: "tests", file: "src/x.ts", line: 42, impact: "the loop never ends", fix: "stop the loop" })),
        found(),
      ],
    });
    server = o.server;
    check(o.run.code === 0, `run exit ${o.run.code}: ${o.run.out}${o.run.err}`);
    const view = await call(o.url, "pipeline.read", {});
    const steps = view.steps;
    const pass1 = steps.find((s) => s.kind === "pass" && s.label === "pass 1");
    check(pass1, `no pass 1 step: ${JSON.stringify(steps.map((s) => [s.id, s.kind, s.label]))}`);
    const children = steps.filter((s) => s.parent === pass1.id);
    const order = children.map((s) => s.kind);
    const grader = order.indexOf("grade") >= 0 ? order.indexOf("grade") : order.findIndex((k) => /grad/.test(k));
    const review = order.indexOf("review");
    check(review >= 0, `no review step in pass 1: ${order}`);
    check(grader >= 0 && grader < review, `review not after grader: ${order}`);
    check(pass1.result === "red", `pass 1 result ${pass1.result}`);
    const log = readFileSync(join(work, ".werk", "pipeline.jsonl"), "utf8");
    check(/"kind":"review"/.test(log), "pipeline log has no review step");
    const p2 = prompts("builder")[1] ?? "";
    for (const part of ["tests", "HIGH", "src/x.ts", "42", "the loop never ends", "stop the loop"])
      check(p2.includes(part), `builder prompt of pass 2 lacks "${part}": ${p2}`);
  } else if (scenario === "36.2") {
    const o = await open({
      targets: { test: "true" },
      checks: ["test"],
      builders: [build({ "a.txt": "1\n" }), build({ "b.txt": "2\n" })],
      reviewers: [found(finding("LOW", { impact: "a style point" }), finding("SEVERE", { impact: "an odd severity" })), found()],
    });
    server = o.server;
    check(o.run.code === 0, `run exit ${o.run.code}: ${o.run.out}${o.run.err}`);
    const board = await call(o.url, "board.list", {});
    const t = board.tickets[0];
    check(t?.column === "done" && t.passes === 1, `ticket: ${JSON.stringify(t)}`);
    const view = await call(o.url, "pipeline.read", {});
    const passes = view.steps.filter((s) => s.kind === "pass");
    check(passes.length === 1 && passes[0]?.result === "green", `passes: ${JSON.stringify(passes.map((s) => s.result))}`);
    const reviews = view.steps.filter((s) => s.kind === "review");
    check(reviews.length === 1, `review steps: ${reviews.length}`);
    const text = detail(reviews[0]?.detail);
    check(text.includes("a style point") && text.includes('"severity":"LOW"'), `LOW finding not recorded as written: ${text}`);
    check(text.includes("an odd severity") && text.includes('"severity":"SEVERE"'), `SEVERE finding not recorded as written: ${text}`);
    check(launches("reviewer").length === 1, `reviewer launches: ${launches("reviewer").length}`);
  } else if (scenario === "36.3") {
    const o = await open({
      targets: { test: "true" },
      checks: ["test"],
      builders: [build({ "a.txt": "1\n" }), build({ "b.txt": "2\n" }), build({ "c.txt": "3\n" })],
      reviewers: [
        found(finding("HIGH", { impact: "first issue" })),
        found(finding("HIGH", { impact: "second issue" })),
        found(finding("CRITICAL", { impact: "third issue" })),
      ],
    });
    server = o.server;
    check(o.run.code === 0, `run exit ${o.run.code}: ${o.run.out}${o.run.err}`);
    const b = prompts("builder");
    check(b.length === 3, `builder launches: ${b.length}`);
    check((b[1] ?? "").includes("first issue"), "prompt for pass 2 lacks the finding of review 1");
    check((b[2] ?? "").includes("second issue"), "prompt for pass 3 lacks the finding of review 2");
    check(!(b[2] ?? "").includes("first issue"), "prompt for pass 3 holds the finding of review 1");
    const board = await call(o.url, "board.list", {});
    const t = board.tickets[0];
    check(t?.column === "done" && t.passes === 3, `ticket: ${JSON.stringify(t)}`);
    check(launches("reviewer").length === 2, `reviewer launches: ${launches("reviewer").length}`);
    check(!prompts("reviewer").some((p) => p.includes("third issue")), "unexpected third review");
    const view = await call(o.url, "pipeline.read", {});
    const reviews = view.steps.filter((s) => s.kind === "review");
    const advice = reviews.filter((s) => detail(s.detail).includes("Advice, which blocks nothing"));
    const real = reviews.filter((s) => !advice.includes(s));
    check(real.length === 2, `review steps that read a diff: ${real.length} of ${reviews.length}`);
    check(advice.length === 1, `advice steps: ${advice.length}`);
    check(detail(advice[0]?.detail).includes("second issue"), "advice lacks the finding of review 2");
    check(advice[0]?.result === "green", "advice step is not green");
  } else if (scenario === "36.4") {
    const o = await open({
      targets: { e2e: 'if [ -n "$$WERK_SHOTS_DIR" ]; then echo x > "$$WERK_SHOTS_DIR/a.png"; fi' },
      checks: ["e2e"],
      builders: [build({ "server/app.ts": "export const a = 1\n" })],
    });
    server = o.server;
    check(o.run.code === 0, `run exit ${o.run.code}: ${o.run.out}${o.run.err}`);
    const view = await call(o.url, "pipeline.read", {});
    check(view.steps.filter((s) => s.kind === "visual").length === 0, "a visual judge step ran");
    check(launches("visual-judge").length === 0, "a visual judge agent launched");
    check(view.steps.some((s) => s.kind === "review" && s.result === "green"), "no green review");
    const passes = view.steps.filter((s) => s.kind === "pass");
    check(passes.length === 1 && passes[0]?.result === "green", `passes: ${JSON.stringify(view.steps.map((s) => [s.id, s.kind, s.result, s.gate, s.cause]))}`);
    const board = await call(o.url, "board.list", {});
    check(board.tickets[0]?.column === "done", `ticket: ${JSON.stringify(board.tickets[0])}`);
  } else if (scenario === "36.5") {
    const o = await open({
      // Each pass must find its screenshot folder empty and outside the worktree; it then writes the narrow shot.
      targets: {
        // The merge check runs the target with no screenshot folder, and passes.
        e2e: 'if [ -z "$$WERK_SHOTS_DIR" ]; then exit 0; fi; test -d "$$WERK_SHOTS_DIR" && test -z "$$(ls -A "$$WERK_SHOTS_DIR")" && case "$$WERK_SHOTS_DIR" in "$$PWD"/*) exit 1;; esac && echo x > "$$WERK_SHOTS_DIR/chat-narrow.png"',
      },
      checks: ["e2e"],
      builders: [build({ "client/Chat.tsx": "export {}\n" }), build({ "client/Chat.tsx": "export const a = 1\n" })],
      judges: [found(finding("HIGH", { area: "ui", file: "chat-narrow.png", line: null, impact: "the state text wraps below the header row" })), found()],
    });
    server = o.server;
    check(o.run.code === 0, `run exit ${o.run.code}: ${o.run.out}${o.run.err}`);
    const view = await call(o.url, "pipeline.read", {});
    const pass1 = view.steps.find((s) => s.kind === "pass" && s.label === "pass 1");
    check(pass1, "no pass 1");
    const kids = view.steps.filter((s) => s.parent === pass1.id);
    const review = kids.findIndex((s) => s.kind === "review");
    const visual = kids.findIndex((s) => s.kind === "visual");
    check(review >= 0 && visual > review, `visual not after review: ${kids.map((s) => s.kind)}`);
    const v = kids[visual];
    check(typeof v?.wallMs === "number", "visual step has no wall time");
    check(v?.cost && typeof v.cost.usd === "number" && v.cost.usd > 0 && v.cost.tokens !== undefined, `visual step cost: ${JSON.stringify(v?.cost)}`);
    check(pass1.result === "red", `pass 1 result ${pass1.result}`);
    const p2 = prompts("builder")[1] ?? "";
    check(p2.includes("the state text wraps below the header row"), `pass 2 prompt lacks the finding: ${p2}`);
    check(/chat-narrow\.png/.test(p2) || /screenshots are in/i.test(p2), `pass 2 prompt lacks the screenshot: ${p2}`);
    const judge = prompts("visual-judge")[0] ?? "";
    check(/chat-narrow\.png/.test(judge), `judge prompt lacks the screenshot: ${judge}`);
    // Pass 2 is green only when its e2e check found an empty folder, so the ticket is done in two passes.
    const board = await call(o.url, "board.list", {});
    const t = board.tickets[0];
    check(t?.column === "done" && t.passes === 2, `ticket: ${JSON.stringify(t)}`);
  } else throw new Error(`unknown scenario ${scenario}`);
  console.log(`ok ${scenario}`);
} catch (e) {
  failure = e;
} finally {
  server?.kill();
  const pidFile = join(work, ".werk", "core.json");
  if (existsSync(pidFile)) {
    const m = /"pid":(\d+)/.exec(readFileSync(pidFile, "utf8"));
    if (m) try { process.kill(Number(m[1]), "SIGTERM"); } catch {}
  }
}
if (failure) {
  console.log(String((failure as Error).stack ?? failure));
  process.exit(1);
}
process.exit(0);
