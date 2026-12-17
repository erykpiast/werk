// Shared kit of the hbC tests: a served copy of the base project with a decided subtree `app`, a target repository, and a scripted builder (the fake agent).
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { call } from "../core/program/src/wire-client.ts";
import { mapPaths, planPaths } from "../core/program/src/mapfolder.ts";

export const ROOT = join(import.meta.dir, "..");
export const CLI_DEFAULT = join(ROOT, "core/program/src/cli.ts");
const FAKE_BIN = join(ROOT, "testing/fake-agent/bin");
const at = "2026-01-01T00:00:00Z";

export type Step = Record<string, unknown>;
export const result = (usd = 0.25): Step => ({ event: { type: "result", subtype: "success", is_error: false, total_cost_usd: usd, duration_ms: 10 } });
export const edit = (path: string, content: string): Step => ({ edit: { path, content } });
export const say = (text: string): Step => ({ event: { type: "assistant", message: { id: "m1", content: [{ type: "text", text }] } } });
export const reply = (files: Record<string, string>, usd = 0.25): Step[] => [...Object.entries(files).map(([p, c]) => edit(p, c)), result(usd)];
export const ticketText = (title: string, blockedBy = "", checks = ["test"]) =>
  `title: ${title}\ncites: app\nblocked_by: ${blockedBy}\nstories: 1\ntouches: ${title.toLowerCase().replaceAll(" ", "-")}\n\n## What to build\n\nBuild ${title}.\n\n## Acceptance criteria\n\n- [ ] ${title} works.\n\n## Checks\n\n${checks.map((c) => `- \`make ${c}\``).join("\n")}\n`;
const verdict = (item: string, score: number) => JSON.stringify({ item, score, gap: score < 3 ? "a gap" : "" });
const PASS_ALL = [verdict("criterion-1", 5), verdict("card:app", 5), verdict("scope", 5)];
const passing = (): Step[][] => Array.from({ length: 30 }, () => [say(PASS_ALL.join("\n")), result(0.1)]);
const quiet = (): Step[][] => Array.from({ length: 30 }, () => [say("Nothing to report."), result(0.1)]);

const decidedCard = (id: string, parent: string) => [
  { type: "map:node-added", at, actor: "t", id, kind: "card", title: id, why: "w", body: "", status: "open", who: "me", parent, whyNot: "", url: "", finding: "", noBasis: "", unchallenged: "", obligation: "" },
  { type: "map:accepted", at, actor: "t", id },
  { type: "map:kill-added", at, actor: "t", id, form: "revisit", source: "", metric: "", threshold: "", window: "", minSample: 0, text: "", reason: "", reviewDate: "", fallback: "" },
  { type: "map:status-set", at, actor: "t", id, status: "decided" },
];

export function git(cwd: string, ...args: string[]): string {
  return Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, stdout: "pipe", stderr: "pipe" }).stdout.toString().trim();
}

export function targetRepo(parent: string, targets: Record<string, string>) {
  const dir = join(parent, "target");
  mkdirSync(dir);
  git(dir, "init", "-q", "-b", "main");
  writeFileSync(join(dir, "Makefile"), Object.entries(targets).map(([n, r]) => `${n}:\n\t@${r}\n`).join("\n"));
  writeFileSync(join(dir, "README"), "target\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "start");
  return { dir, git: (...args: string[]) => git(dir, ...args) };
}

export function check(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    console.log(`FAIL: ${msg}`);
    process.exit(1);
  }
}

export interface Options {
  /** the project folder: a copy of the base (WERK_BASE) */
  work: string;
  tickets: Record<string, string>;
  targets: Record<string, string>;
  replies: Step[][];
  cli?: string;
  unplaced?: boolean;
}

export async function startProject(o: Options) {
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), "hbC-run-")));
  const scriptPath = join(scratch, "script.json");
  writeFileSync(scriptPath, JSON.stringify({ roles: { builder: { replies: o.replies }, grader: { replies: passing() }, reviewer: { replies: quiet() }, "visual-judge": { replies: quiet() } } }));
  const env: Record<string, string> = {
    ...(process.env as Record<string, string>),
    PATH: [FAKE_BIN, ...(process.env.PATH ?? "").split(delimiter)].join(delimiter),
    WERK_FAKE_SCRIPT: scriptPath,
    WERK_PROBE_URL: "off",
    WERK_DEV: "0",
    WERK_MACHINE_LOAD: "0",
    WERK_TREE_PORT_FIRST: process.env.WERK_PORT_FIRST ?? "41200",
    WERK_TREE_PORT_LAST: process.env.WERK_PORT_LAST ?? "41299",
    WERK_TREE_PORT_SIZE: "10",
    WERK_TREE_PORTS_DIR: join(scratch, "ports"),
  };
  const cli = o.cli ?? CLI_DEFAULT;
  const dir = o.work;
  const run = async (args: string[], extra: Record<string, string> = {}) => {
    const proc = Bun.spawn([process.execPath, cli, ...args], { cwd: dir, env: { ...env, ...extra }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
    const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
    return { out, err, code };
  };
  const proc = Bun.spawn([process.execPath, cli, "serve"], { cwd: dir, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const reader = proc.stdout.getReader();
  const dec = new TextDecoder();
  let seen = "";
  let url = "";
  while (!url) {
    const { value, done } = await reader.read();
    if (done) throw new Error(`serve ended: ${seen}${await new Response(proc.stderr).text()}`);
    seen += dec.decode(value, { stream: true });
    url = /serving .* at (http:\/\/\S+)/.exec(seen)?.[1] ?? "";
  }
  const stop = async () => {
    proc.kill("SIGTERM");
    await Promise.race([proc.exited, Bun.sleep(5000)]);
  };
  appendFileSync(mapPaths(dir).log, `${decidedCard("app", "what").map((e) => JSON.stringify(e)).join("\n")}\n`);
  const paths = planPaths(dir, "app");
  mkdirSync(paths.tickets, { recursive: true });
  for (const [name, text] of Object.entries(o.tickets)) writeFileSync(join(paths.tickets, name), text);
  writeFileSync(paths.spec, "## User stories\n\n1. As a person, I want it.\n");
  const target = targetRepo(realpathSync(mkdtempSync(join(tmpdir(), "hbC-target-"))), o.targets);
  const must = (r: { code: number; out: string; err: string }, what: string) => check(r.code === 0, `${what} failed: ${r.err}${r.out}`);
  must(await run(["target", target.dir]), "werk target");
  if (!o.unplaced) must(await run(["ticket", "place", "app"]), "werk ticket place");
  const board = () => call(url, "board.list", {});
  const until = async <T>(read: () => Promise<T | undefined | false>, what: string, ms = 20000): Promise<T> => {
    const deadline = Date.now() + ms;
    for (;;) {
      const v = await read();
      if (v) return v;
      check(Date.now() <= deadline, `timed out waiting for ${what}`);
      await Bun.sleep(25);
    }
  };
  return { dir, url, target, run, board, until, stop, scriptPath, scratch, paths: mapPaths(dir) };
}
export { call, existsSync, readFileSync, writeFileSync, join, mapPaths };

// Soft checks: every failure is printed, and `done` exits 1 when there was one.
const failures: string[] = [];
export function soft(cond: unknown, msg: string): boolean {
  if (!cond) {
    failures.push(msg);
    console.log(`FAIL: ${msg}`);
  }
  return !!cond;
}
export function done(): never {
  console.log(failures.length === 0 ? "PASS" : `${failures.length} failure(s)`);
  process.exit(failures.length === 0 ? 0 : 1);
}

/** A bare `werk serve` in a folder (no run set up). */
export async function serveOnly(dir: string) {
  const env: Record<string, string> = { ...(process.env as Record<string, string>), WERK_PROBE_URL: "off", WERK_DEV: "0" };
  const proc = Bun.spawn([process.execPath, CLI_DEFAULT, "serve"], { cwd: dir, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const reader = proc.stdout.getReader();
  const dec = new TextDecoder();
  let seen = "";
  let url = "";
  while (!url) {
    const { value, done: d } = await reader.read();
    if (d) throw new Error(`serve ended: ${seen}${await new Response(proc.stderr).text()}`);
    seen += dec.decode(value, { stream: true });
    url = /serving .* at (http:\/\/\S+)/.exec(seen)?.[1] ?? "";
  }
  return { url, stop: async () => { proc.kill("SIGTERM"); await Promise.race([proc.exited, Bun.sleep(5000)]); } };
}
