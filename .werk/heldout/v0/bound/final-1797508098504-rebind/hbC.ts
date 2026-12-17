import { cpSync, mkdirSync, mkdtempSync, readdirSync, symlinkSync, writeFileSync as wf, realpathSync, readFileSync as rf, existsSync as ex, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readRecords } from "../testing/fake-agent/src/index.ts";
import { call, check, done, git, mapPaths, reply, result, serveOnly, soft, startProject, ticketText } from "./hbC_kit.ts";

const scenario = process.argv[2];
const work = process.env.WERK_WORK as string;
const lines = (path: string) => rf(path, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));

async function s24_1() {
  check(!ex(mapPaths(work).pipelineLog), "the base project has a pipeline log already");
  const p = await startProject({
    work,
    tickets: { "01-one.md": ticketText("One") },
    targets: { test: 'test -f good.txt || { echo "good.txt is missing"; exit 1; }' },
    replies: [reply({ "bad.txt": "x\n" }), reply({ "good.txt": "y\n" })],
  });
  const ran = await p.run(["run", "app", "--wait"]);
  check(ran.code === 0, `werk run failed: ${ran.err}${ran.out}`);
  const log = lines(p.paths.pipelineLog);
  const runs = new Set(log.map((e) => e.run));
  soft(runs.size === 1, `lines carry ${runs.size} run ids: ${[...runs]}`);
  const steps = new Map<string, { s: number; e: number }>();
  for (const e of log) if (e.step) {
    const v = steps.get(e.step) ?? { s: 0, e: 0 };
    if (e.type === "pipeline:started") v.s++;
    if (e.type === "pipeline:ended") v.e++;
    steps.set(e.step, v);
  }
  soft([...steps.values()].every((v) => v.s === 1 && v.e === 1), `not every step has one started and one ended line: ${JSON.stringify([...steps])}`);
  const view = await call(p.url, "pipeline.read", {});
  const agent = view.steps.find((s) => s.kind === "agent" && s.id.endsWith("p1.agent"));
  if (soft(agent, "no agent session step for pass 1")) {
    soft(typeof agent!.wallMs === "number", "agent step has no wall time");
    soft(agent!.cost && typeof agent!.cost.usd === "number" && agent!.cost.tokens && "input" in agent!.cost.tokens && "cacheWrite" in agent!.cost.tokens, `agent step has no cost with token breakdown: ${JSON.stringify(agent!.cost)}`);
    soft(agent!.result === "green", `agent result ${agent!.result}`);
    const ended = log.find((e) => e.type === "pipeline:ended" && e.step === agent!.id);
    soft(typeof ended?.detail === "string" && /transcript/.test(ended.detail), `the ended line of the agent session names no transcript file: ${JSON.stringify(ended)}`);
    if (typeof ended?.detail === "string") soft(ex(join(p.paths.folder, ended.detail)), "the named transcript file does not exist");
  }
  const chk = view.steps.find((s) => s.kind === "check" && s.id.endsWith("p1.check-test"));
  if (soft(chk, "no check step for pass 1")) {
    soft(chk!.result === "red", `check result ${chk!.result}`);
    soft(chk!.gate && chk!.cause, `check has no gate/cause: ${chk!.gate}/${chk!.cause}`);
    soft(typeof chk!.exitCode === "number" && chk!.exitCode !== 0, `check exit code ${chk!.exitCode}`);
    soft(typeof chk!.wallMs === "number", "check has no time");
    const ended = log.find((e) => e.type === "pipeline:ended" && e.step === chk!.id);
    soft(typeof ended?.detail === "string" && /checks\//.test(ended.detail) && ex(join(p.paths.folder, ended.detail)), `the ended line of the check names no output file: ${JSON.stringify(ended)}`);
  }
  const pass = view.steps.find((s) => s.id.endsWith("b1.p1"));
  soft(pass?.result === "red", `pass 1 result ${pass?.result}`);
  await p.stop();
  done();
}

async function s24_2() {
  const base = { actor: "agent", run: "r1" };
  const ln = [
    { type: "pipeline:started", at: "2026-01-01T00:00:00Z", ...base, step: "s1", kind: "agent", label: "one" },
    { type: "pipeline:ended", at: "2026-01-01T00:00:01Z", ...base, step: "s1", wallMs: 1000, result: "green", cost: { usd: 1.2, tokens: { input: 1, output: 2, cacheRead: 3, cacheWrite: 4 } } },
    { type: "pipeline:ended", at: "2026-01-01T00:00:02Z", ...base, step: "ghost", wallMs: 5, result: "green" },
  ];
  mkdirSync(mapPaths(work).folder, { recursive: true });
  wf(mapPaths(work).pipelineLog, `${ln.map((l) => JSON.stringify(l)).join("\n")}\n`);
  const s = await serveOnly(work);
  const view = await call(s.url, "pipeline.read", {});
  await s.stop();
  check(view.steps.length === 1, `expected 1 step, saw ${view.steps.length}`);
  const st = view.steps[0]!;
  soft(st.id === "s1" && st.wallMs === 1000 && st.cost?.usd === 1.2 && st.result === "green", `first step wrong: ${JSON.stringify(st)}`);
  soft(!view.steps.some((x) => x.id === "ghost"), "the stray line became a step");
  const stray = view.setAside[0];
  soft(view.setAside.length === 1 && stray?.line === 3, `stray line not named by position 3: ${JSON.stringify(view.setAside)}`);
  soft(typeof stray?.why === "string" && /no started step/.test(stray.why), `no plain reason: ${stray?.why}`);
  done();
}

async function s24_3() {
  const base = { actor: "agent", run: "r1" };
  const ln = [
    { type: "pipeline:started", at: "2026-01-01T00:00:00Z", ...base, step: "s1", kind: "agent", label: "one" },
    { type: "pipeline:ended", at: "2026-01-01T00:00:01Z", ...base, step: "s1", wallMs: 1000, result: "green", cost: { usd: 1.2, tokens: { input: 1, output: 2, cacheRead: 3, cacheWrite: 4 } } },
  ];
  mkdirSync(mapPaths(work).folder, { recursive: true });
  const before = `${ln.map((l) => JSON.stringify(l)).join("\n")}\n`;
  wf(mapPaths(work).pipelineLog, before);
  const s = await serveOnly(work);
  const first = await call(s.url, "pipeline.read", {});
  check(first.steps[0]?.cost?.usd === 1.2, "the session does not show 1.20 first");
  await call(s.url, "pipeline.correct-cost", { run: "r1", step: "s1", cost: { usd: 0.85, tokens: { input: 1, output: 2, cacheRead: 3, cacheWrite: 4 } }, actor: "person" });
  const view = await call(s.url, "pipeline.read", {});
  await s.stop();
  soft(view.steps[0]?.cost?.usd === 0.85, `folded cost ${view.steps[0]?.cost?.usd}`);
  const after = rf(mapPaths(work).pipelineLog, "utf8");
  soft(after.startsWith(before), "the original lines changed");
  soft(after.split("\n").filter(Boolean).length === 3 && after.includes('"usd":1.2'), "the original ended line with 1.2 is missing or the correction line is not appended");
  done();
}

async function s24_4() {
  const sh = (...a: string[]) => git(work, ...a);
  const paths = mapPaths(work);
  wf(paths.pipelineLog, "");
  sh("add", "-A", "-f");
  sh("commit", "-q", "-m", "base");
  const ignoreBefore = rf(paths.ignore, "utf8");
  check(!/transcripts|checks/.test(ignoreBefore), "ignore rules list the folders already");
  const s = await serveOnly(work);
  await call(s.url, "pipeline.start", { run: "r1", step: "a", kind: "agent", label: "session", actor: "agent" });
  const ignoreAfter = rf(paths.ignore, "utf8");
  soft(/^\/transcripts\/$/m.test(ignoreAfter) && /^\/checks\/$/m.test(ignoreAfter), `ignore rules after first start: ${JSON.stringify(ignoreAfter)}`);
  await call(s.url, "pipeline.end", { run: "r1", step: "a", wallMs: 5, result: "green", actor: "agent", detail: { kind: "transcript", text: "hello" } });
  await call(s.url, "pipeline.start", { run: "r1", step: "c", kind: "check", label: "make test", actor: "agent" });
  await call(s.url, "pipeline.end", { run: "r1", step: "c", wallMs: 5, result: "green", actor: "agent", detail: { kind: "check", text: "ok" } });
  await s.stop();
  soft(ex(join(paths.transcripts, "r1.a.txt")) || readdirSync(paths.transcripts).length > 0, "no transcript file written");
  const status = sh("status", "--porcelain", "--untracked-files=all");
  console.log(status);
  soft(/^ ?M .*\.werk\/pipeline\.jsonl$/m.test(status), `git status does not show the pipeline log as a tracked file with changes:\n${status}`);
  soft(!/transcripts|checks/.test(status), `git status shows a detail file:\n${status}`);
  done();
}

async function s24_5() {
  // A copy of the program in its own repository: werk's own repository, as the program sees it.
  const top = realpathSync(mkdtempSync(join(tmpdir(), "hbC-code-")));
  const root = join(import.meta.dir, "..");
  cpSync(join(root, "core", "program"), join(top, "core", "program"), { recursive: true });
  symlinkSync(join(root, "node_modules"), join(top, "node_modules"));
  git(top, "init", "-q", "-b", "main");
  wf(join(top, ".gitignore"), "node_modules\n");
  git(top, "add", "-A");
  git(top, "commit", "-q", "-m", "code");
  const head = git(top, "rev-parse", "HEAD");
  const cli = join(top, "core/program/src/cli.ts");
  appendFileSync(join(top, "core/program/src/pipeline-ops.ts"), "\n// an uncommitted change\n");
  const one = async (w: string) => {
    const p = await startProject({ work: w, cli, tickets: { "01-one.md": ticketText("One") }, targets: { test: "true" }, replies: [reply({ "one.txt": "1\n" })] });
    const ran = await p.run(["run", "app", "--wait"]);
    const view = await call(p.url, "pipeline.read", {});
    await p.stop();
    return { ran, view, p };
  };
  const dirty = await one(work);
  soft(dirty.ran.code === 0, `the run was refused or failed: ${dirty.ran.err}${dirty.ran.out}`);
  const stamp = dirty.view.stamps[0];
  soft(stamp?.commit === head, `stamp commit ${stamp?.commit} != ${head}`);
  soft(/^[0-9a-f]{16}$/.test(stamp?.changes ?? ""), `stamp has no hash of changes: ${JSON.stringify(stamp)}`);
  const patch = join(dirty.p.paths.patches, `${stamp?.changes}.patch`);
  soft(ex(patch) && rf(patch, "utf8").includes("an uncommitted change"), `no patch file named by the hash holding the change: ${patch}`);
  // A clean tree.
  git(top, "add", "-A");
  git(top, "commit", "-q", "-m", "change");
  const head2 = git(top, "rev-parse", "HEAD");
  const work2 = realpathSync(mkdtempSync(join(tmpdir(), "hbC-work2-")));
  cpSync(process.env.WERK_BASE as string, work2, { recursive: true });
  const clean = await one(work2);
  const stamp2 = clean.view.stamps[0];
  soft(clean.ran.code === 0, `the clean run failed: ${clean.ran.err}`);
  soft(stamp2?.commit === head2 && stamp2?.changes === undefined, `clean stamp: ${JSON.stringify(stamp2)}`);
  done();
}

async function s25_1() {
  const p = await startProject({ work, tickets: { "01-one.md": ticketText("One"), "02-two.md": ticketText("Two", "1") }, targets: { test: "true" }, replies: [reply({ "one.txt": "1\n" }), reply({ "two.txt": "2\n" }, 0.5)] });
  const before = await p.board();
  soft(before.tickets.every((t) => t.column === "ready" || t.column === "blocked"), "tickets not placed");
  const ran = await p.run(["run", "app", "--wait"]);
  check(ran.code === 0, `werk run failed: ${ran.err}${ran.out}`);
  const b = (await Bun.file(p.paths.board).text()).split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const moves = (id: string) => b.filter((e) => e.type === "board:moved" && e.id === id).map((e) => e.to);
  soft(JSON.stringify(moves("app/01")) === '["building","merging","done"]', `first ticket moves: ${moves("app/01")}`);
  soft(JSON.stringify(moves("app/02")) === '["ready","building","merging","done"]', `second ticket moves: ${moves("app/02")}`);
  const idx = (id: string, to: string) => b.findIndex((e) => e.type === "board:moved" && e.id === id && e.to === to);
  soft(idx("app/02", "ready") > idx("app/01", "done"), "second ticket became ready before the first was done");
  const subjects = p.target.git("log", "--first-parent", "--format=%s", "main").split("\n");
  soft(subjects[0] === "werk: merge app/02" && subjects[1] === "werk: merge app/01", `main line: ${subjects}`);
  const board = await p.board();
  const run = board.runs[0];
  soft(run?.pid === null && run?.gate === "open", `run state: ${JSON.stringify({ pid: run?.pid, gate: run?.gate })}`);
  soft(ran.out.includes("G2 of run app.r1 is open"), "G2 is not open on the digest");
  soft(ran.out.includes("- app/01 One: 1 pass, $0.25") && ran.out.includes("- app/02 Two: 1 pass, $0.50"), `digest: ${ran.out}`);
  await p.stop();
  done();
}

async function s25_2() {
  const p = await startProject({ work, tickets: { "01-one.md": ticketText("One") }, targets: { test: 'test -f good.txt || { echo "good.txt is missing"; exit 1; }' }, replies: [reply({ "bad.txt": "x\n" }), reply({ "good.txt": "y\n" })] });
  const ran = await p.run(["run", "app", "--wait"]);
  check(ran.code === 0, `werk run failed: ${ran.err}${ran.out}`);
  const view = await call(p.url, "pipeline.read", {});
  soft(JSON.stringify(view.steps.filter((s) => s.kind === "pass").map((s) => s.result)) === '["red","green"]', "pass results not red then green");
  const prompts = readRecords(p.scriptPath).filter((r) => r.kind === "message" && r.role === "builder");
  soft(prompts.length === 2, `builder prompts: ${prompts.length}`);
  soft(prompts[1]?.text.includes("make test failed:") && prompts[1]?.text.includes("good.txt is missing"), "pass 2 prompt lacks the failed check and the end of its output");
  const b = (await Bun.file(p.paths.board).text()).split("\n").filter(Boolean).map((l) => JSON.parse(l));
  soft(b.some((e) => e.type === "board:moved" && e.id === "app/01" && e.to === "merging"), "no move to merging");
  soft(b.some((e) => e.type === "board:moved" && e.id === "app/01" && e.to === "done"), "no move to done");
  soft(ran.out.includes("- app/01 One: 2 passes"), `digest: ${ran.out}`);
  await p.stop();
  done();
}

async function s25_3() {
  const p = await startProject({ work, tickets: { "01-one.md": ticketText("One") }, targets: { test: "true" }, replies: [[{ wait: 60000 }, result()], reply({ "one.txt": "1\n" })] });
  const started = await p.run(["run", "app"]);
  check(started.code === 0, `werk run failed: ${started.err}${started.out}`);
  const running = await p.until(async () => ((await p.board()).pulsing.includes("app/01") ? await p.board() : undefined), "the builder session to run");
  soft(running.tickets[0]?.column === "building", "ticket not building");
  const stopped = await p.run(["run", "app", "--stop"]);
  soft(stopped.code === 0, `stop failed: ${stopped.err}`);
  const after = await p.board();
  soft(after.tickets[0]?.column === "ready" && /stopped/.test(after.tickets[0]?.reason ?? ""), `ticket after stop: ${after.tickets[0]?.column} / ${after.tickets[0]?.reason}`);
  soft(after.pulsing.length === 0, `still pulsing: ${after.pulsing}`);
  soft(!after.tickets.some((t) => t.column === "building"), "building column is not empty");
  const again = await p.run(["run", "app", "--wait"]);
  soft(again.code === 0, `the new run failed: ${again.err}${again.out}`);
  const end = await p.board();
  soft(end.tickets[0]?.column === "done", `ticket after new run: ${end.tickets[0]?.column}`);
  await p.stop();
  done();
}

const table: Record<string, () => Promise<void>> = { "24.1": s24_1, "24.2": s24_2, "24.3": s24_3, "24.4": s24_4, "24.5": s24_5, "25.1": s25_1, "25.2": s25_2, "25.3": s25_3 };
await table[scenario!]!();
