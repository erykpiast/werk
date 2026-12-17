// v0/24 steps: the pipeline log, driven over the wire against a core started by this checkout's own command line.
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = process.env.WERK_ROOT as string;
const work = process.env.WERK_WORK as string;
const extra = process.env.WERK_EXTRA as string;
const scenario = process.argv[2];

const { call } = await import(`${root}/core/program/src/wire-client.ts`);

function check(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`FAIL: ${msg}`);
}
const sh = (cwd: string, ...cmd: string[]) => {
  const r = Bun.spawnSync(cmd, { cwd, env: process.env });
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
};
const git = (cwd: string, ...args: string[]) => sh(cwd, "git", "-c", "user.name=t", "-c", "user.email=t@t", ...args);

/** Starts the core of a project by running a verb of the command line; returns the core's address. */
async function core(project: string, cli = `${root}/core/program/src/cli.ts`): Promise<string> {
  sh(project, process.execPath, cli, "show");
  for (let i = 0; i < 200; i++) {
    const file = join(project, ".werk", "core.json");
    if (existsSync(file)) {
      const lock = JSON.parse(readFileSync(file, "utf8"));
      if (lock.port) return `http://127.0.0.1:${lock.port}`;
    }
    await Bun.sleep(50);
  }
  throw new Error("FAIL: no core started");
}
const logLines = (project: string) =>
  readFileSync(join(project, ".werk", "pipeline.jsonl"), "utf8")
    .split("\n")
    .filter((l) => l.trim() !== "")
    .map((l) => JSON.parse(l));
const actor = "pipeline";
const cost = (usd: number) => ({ usd, tokens: { input: 1000, output: 200, cacheRead: 50, cacheWrite: 10 } });

if (scenario === "24.1") {
  check(!existsSync(join(work, ".werk", "pipeline.jsonl")), "the base project has a pipeline log already");
  const url = await core(work);
  const run = "run1";
  await call(url, "pipeline.start", { run, step: "pass1", kind: "session", label: "builder pass 1", actor });
  await call(url, "pipeline.start", { run, step: "check1", kind: "check", label: "typecheck", parent: "pass1", actor });
  const s = await call(url, "pipeline.end", {
    run, step: "pass1", wallMs: 4200, result: "green", cost: cost(0.75), actor,
    detail: { kind: "transcript", text: "the agent said hello\n" },
  });
  const c = await call(url, "pipeline.end", {
    run, step: "check1", wallMs: 900, result: "red", gate: "typecheck", cause: "type error in a.ts", exitCode: 2, actor,
    detail: { kind: "check", text: "a.ts(1,1): error TS2322\n" },
  });
  const lines = logLines(work);
  check(lines.length === 4, `expected 4 log lines, got ${lines.length}`);
  for (const step of ["pass1", "check1"]) {
    check(lines.filter((l) => l.type === "pipeline:started" && l.step === step).length === 1, `no single started line for ${step}`);
    check(lines.filter((l) => l.type === "pipeline:ended" && l.step === step).length === 1, `no single ended line for ${step}`);
  }
  check(new Set(lines.map((l) => l.run)).size === 1 && lines[0].run === run, "the lines do not share one run id");

  const view = await call(url, "pipeline.read", {});
  check(view.steps.length === 2, `expected 2 folded steps, got ${view.steps.length}`);
  const ses = view.steps.find((x: any) => x.id === "pass1");
  const chk = view.steps.find((x: any) => x.id === "check1");
  check(ses && ses.wallMs === 4200 && ses.result === "green", `session step wrong: ${JSON.stringify(ses)}`);
  check(JSON.stringify(ses.cost) === JSON.stringify(cost(0.75)), `session cost/tokens wrong: ${JSON.stringify(ses.cost)}`);
  check(chk && chk.result === "red" && chk.gate === "typecheck" && chk.cause === "type error in a.ts" && chk.exitCode === 2 && chk.wallMs === 900,
    `check step wrong: ${JSON.stringify(chk)}`);
  const endedS = lines.find((l) => l.type === "pipeline:ended" && l.step === "pass1");
  const endedC = lines.find((l) => l.type === "pipeline:ended" && l.step === "check1");
  check(typeof endedS.detail === "string" && endedS.detail.startsWith("transcripts/"), `session ended line names no transcript: ${endedS.detail}`);
  check(typeof endedC.detail === "string" && endedC.detail.startsWith("checks/"), `check ended line names no output file: ${endedC.detail}`);
  check(readFileSync(join(work, ".werk", endedS.detail), "utf8") === "the agent said hello\n", "transcript file content differs");
  check(readFileSync(join(work, ".werk", endedC.detail), "utf8").includes("TS2322"), "check output file content differs");
  check(s.detail === endedS.detail && c.detail === endedC.detail, "the answers name other files than the log");
  console.log("24.1 ok");
} else if (scenario === "24.2") {
  mkdirSync(join(work, ".werk"), { recursive: true });
  const at = "2026-01-01T00:00:00.000Z";
  const rows = [
    { type: "pipeline:started", at, actor, run: "r1", step: "s1", kind: "session" },
    { type: "pipeline:ended", at, actor, run: "r1", step: "s1", wallMs: 1500, result: "green", cost: cost(0.5) },
    { type: "pipeline:ended", at, actor, run: "r1", step: "never", wallMs: 10, result: "green" },
  ];
  writeFileSync(join(work, ".werk", "pipeline.jsonl"), rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
  const url = await core(work);
  const view = await call(url, "pipeline.read", {});
  check(view.steps.length === 1, `expected 1 step, got ${view.steps.length}`);
  const s = view.steps[0];
  check(s.id === "s1" && s.wallMs === 1500 && s.result === "green" && s.cost?.usd === 0.5, `first step wrong: ${JSON.stringify(s)}`);
  check(!view.steps.some((x: any) => x.id === "never"), "the stray ended line became a step");
  check(view.setAside.length === 1, `expected 1 set-aside line, got ${view.setAside.length}`);
  const a = view.setAside[0];
  check(a.line === 3, `the stray line is named by position ${a.line}, expected 3`);
  check(/no started step/i.test(a.why) && a.why.includes("never"), `the reason is not plain: ${a.why}`);
  console.log("24.2 ok");
} else if (scenario === "24.3") {
  const url = await core(work);
  await call(url, "pipeline.start", { run: "r1", step: "s1", kind: "session", actor });
  await call(url, "pipeline.end", { run: "r1", step: "s1", wallMs: 100, result: "green", cost: cost(1.2), actor });
  let view = await call(url, "pipeline.read", {});
  check(view.steps[0].cost.usd === 1.2, "the cost before the correction is not 1.20");
  await call(url, "pipeline.correct-cost", { run: "r1", step: "s1", cost: cost(0.85), actor });
  view = await call(url, "pipeline.read", {});
  check(view.steps[0].cost.usd === 0.85, `folded cost is ${view.steps[0].cost.usd}, expected 0.85`);
  const lines = logLines(work);
  const ended = lines.find((l) => l.type === "pipeline:ended");
  check(ended && ended.cost.usd === 1.2, "the original ended line no longer shows 1.2");
  check(lines.length === 3 && lines[2].type === "pipeline:cost-corrected", `the correction is not a later line: ${lines.map((l) => l.type)}`);
  console.log("24.3 ok");
} else if (scenario === "24.4") {
  const ignore = join(work, ".werk", ".gitignore");
  const before = readFileSync(ignore, "utf8");
  check(!before.includes("transcripts") && !before.includes("checks"), "the base ignore rules list the detail folders already");
  check(git(work, "add", "-A").code === 0 && git(work, "commit", "-qm", "base").code === 0, "could not commit the base");
  const url = await core(work);
  await call(url, "pipeline.start", { run: "r1", step: "s1", kind: "session", actor });
  const after = readFileSync(ignore, "utf8");
  check(/transcripts/.test(after), `ignore rules lack the transcript folder: ${after}`);
  check(/checks/.test(after), `ignore rules lack the check output folder: ${after}`);
  // The log and the ignore file are now tracked, as a person would commit them.
  git(work, "add", "-A");
  check(git(work, "commit", "-qm", "first start").code === 0, "could not commit the first start");
  await call(url, "pipeline.start", { run: "r1", step: "c1", kind: "check", parent: "s1", actor });
  await call(url, "pipeline.end", { run: "r1", step: "s1", wallMs: 5, result: "green", actor, detail: { kind: "transcript", text: "t\n" } });
  await call(url, "pipeline.end", { run: "r1", step: "c1", wallMs: 5, result: "green", actor, detail: { kind: "check", text: "o\n" } });
  check(existsSync(join(work, ".werk", "transcripts", "r1.s1.txt")), "no transcript file on disk");
  check(existsSync(join(work, ".werk", "checks", "r1.c1.txt")), "no check output file on disk");
  const status = git(work, "status", "--porcelain", "--untracked-files=all").out;
  console.log(status);
  check(/^ ?M .*\.werk\/pipeline\.jsonl$/m.test(status) || /^ ?M pipeline\.jsonl$/m.test(status), `status shows no tracked, changed pipeline log:\n${status}`);
  check(!/transcripts|checks/.test(status), `status shows a detail file:\n${status}`);
  console.log("24.4 ok");
} else if (scenario === "24.5") {
  // werk's own repository is a copy of this checkout's committed code, so the test can change its tree. The core there runs the copy's own program.
  const code = join(extra, "code");
  mkdirSync(code);
  const tar = Bun.spawnSync(["sh", "-c", `git -C '${root}' archive HEAD | tar -x -C '${code}'`]);
  check(tar.exitCode === 0, `could not copy the code: ${tar.stderr}`);
  symlinkSync(`${root}/node_modules`, join(code, "node_modules"));
  // The paths of the override are relative to its own folder, so a copy of it sits beside the copied code.
  mkdirSync(join(code, ".ts"));
  const ts = readFileSync(`${root}/.werk-heldout/tsconfig.run.json`, "utf8");
  writeFileSync(join(code, ".ts", "tsconfig.json"), ts.replaceAll('"./deps', `"${root}/.werk-heldout/deps`));
  process.env.BUN_OPTIONS = `--tsconfig-override=${code}/.ts/tsconfig.json`;
  writeFileSync(join(code, ".git-ignore-me"), "");
  check(git(code, "init", "-q").code === 0, "git init failed");
  writeFileSync(join(code, ".git", "info", "exclude"), "node_modules\n.ts\n.git-ignore-me\n");
  git(code, "add", "-A");
  check(git(code, "commit", "-qm", "code").code === 0, "could not commit the copied code");
  const head = git(code, "rev-parse", "HEAD").out.trim();

  const project = work;
  const url = await core(project, `${code}/core/program/src/cli.ts`);
  // A clean tree: only the commit.
  const clean = await call(url, "pipeline.stamp", { run: "clean1", actor });
  check(clean.commit === head, `clean stamp commit ${clean.commit}, expected ${head}`);
  check(clean.changes === undefined, `clean stamp holds a hash: ${clean.changes}`);
  const cleanLine = logLines(project).find((l) => l.type === "pipeline:stamped" && l.run === "clean1");
  check(cleanLine && cleanLine.commit === head && cleanLine.changes === undefined, `clean stamp line wrong: ${JSON.stringify(cleanLine)}`);

  // An uncommitted change in the pipeline code.
  appendFileSync(join(code, "core", "pipeline", "logic", "src", "fold.ts"), "\n// uncommitted-marker-24-5\n");
  const dirty = await call(url, "pipeline.stamp", { run: "dirty1", actor });
  check(dirty.commit === head, `stamp commit ${dirty.commit}, expected ${head}`);
  check(typeof dirty.changes === "string" && dirty.changes.length > 0, `stamp holds no hash: ${JSON.stringify(dirty)}`);
  const line = logLines(project).find((l) => l.type === "pipeline:stamped" && l.run === "dirty1");
  check(line && line.commit === head && line.changes === dirty.changes, `stamp line wrong: ${JSON.stringify(line)}`);
  const patchFolder = join(project, ".werk", "patches");
  const files = existsSync(patchFolder) ? readdirSync(patchFolder) : [];
  check(files.some((f) => f.includes(dirty.changes)), `no patch named by the hash in ${patchFolder}: ${files}`);
  const patch = readFileSync(join(patchFolder, files.find((f) => f.includes(dirty.changes)) as string), "utf8");
  check(patch.includes("uncommitted-marker-24-5") && patch.includes("fold.ts"), "the patch does not hold the uncommitted change");
  check(existsSync(join(project, ".werk", "board.jsonl")) || existsSync(patchFolder), "the patch folder is not beside the board");
  const view = await call(url, "pipeline.read", {});
  check(view.stamps.some((s: any) => s.run === "dirty1" && s.changes === dirty.changes), "the folded log lacks the stamp");
  console.log("24.5 ok");
} else {
  throw new Error(`unknown scenario ${scenario}`);
}
