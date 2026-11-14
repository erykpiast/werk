import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { chmodSync, existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runGit } from "../server/pipeline/git";
import { openWorktree } from "../server/pipeline/worktree";
import { boardEvents, cleanup, git, made, pipelineText, setup, main, type Ctx } from "./lib-b2";

setDefaultTimeout(120000);
afterAll(cleanup);

/**
 * A `git` found first on the search list. It logs every call made in the target repository, and
 * plays another git process: mode "once" holds the ref lock of ticket app/1 for the first
 * `worktree add` only, mode "all" fails every `rev-parse` with git's own lock message, and mode
 * "slow" pauses inside each `worktree add` so that overlap would show.
 */
function fakeGit(c: Ctx) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-b01git-")));
  made.push(dir);
  const real = Bun.which("git") as string;
  const log = join(dir, "calls.log");
  const state = join(dir, "held-once");
  writeFileSync(
    join(dir, "git"),
    `#!/bin/sh
here=$(pwd -P)
if [ "$here" = "$FG_TARGET" ]; then
  echo "start|$*" >> "$FG_LOG"
  case "$FG_MODE" in
    once)
      if [ "$1" = worktree ] && [ "$2" = add ] && [ ! -e "$FG_STATE" ]; then
        : > "$FG_STATE"
        mkdir -p "$FG_TARGET/.git/refs/heads/werk-ticket/app"
        : > "$FG_TARGET/.git/refs/heads/werk-ticket/app/1.lock"
        "$FG_REAL" "$@"; code=$?
        rm -f "$FG_TARGET/.git/refs/heads/werk-ticket/app/1.lock"
        echo "end|$*" >> "$FG_LOG"
        exit $code
      fi;;
    all)
      if [ "$1" = rev-parse ]; then
        echo "fatal: Unable to create '$FG_TARGET/.git/index.lock': File exists." >&2
        echo "Another git process seems to be running in this repository, e.g. an editor opened by 'git commit'." >&2
        echo "end|$*" >> "$FG_LOG"
        exit 128
      fi;;
    slow)
      if [ "$1" = worktree ] && [ "$2" = add ]; then
        sleep 0.4
        "$FG_REAL" "$@"; code=$?
        echo "end|$*" >> "$FG_LOG"
        exit $code
      fi;;
  esac
  "$FG_REAL" "$@"; code=$?
  echo "end|$*" >> "$FG_LOG"
  exit $code
fi
exec "$FG_REAL" "$@"
`,
  );
  chmodSync(join(dir, "git"), 0o755);
  const env = (mode: string): Record<string, string> => ({
    PATH: `${dir}:${c.env.PATH}`,
    FG_TARGET: c.target,
    FG_LOG: log,
    FG_STATE: state,
    FG_REAL: real,
    FG_MODE: mode,
  });
  const calls = () => (existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean) : []);
  return { env, calls };
}

const build = (c: Ctx, extra: Record<string, string>) => {
  const r = Bun.spawnSync([process.execPath, main, "build", "app/1"], { cwd: c.dir, env: { ...c.env, ...extra } });
  return { code: r.exitCode, text: r.stdout.toString() + r.stderr.toString() };
};
const triesIn = (text: string) => [...text.matchAll(/"tries"\s*:\s*(\d+)/g)].map((m) => Number(m[1]));

describe("01", () => {
  test("01.1 a git command that hits a lock once is tried again and the build goes on", async () => {
    const c = await setup("b01a");
    const g = fakeGit(c);
    const r = build(c, g.env("once"));
    expect(r.text).toContain("green");
    expect(r.code).toBe(0);
    // the command ran twice: the lock held the first try only
    const adds = g.calls().filter((l) => l.startsWith("start|worktree add"));
    expect(adds).toHaveLength(2);
    const ended = boardEvents(c).find((e) => e.type === "build_ended");
    expect(ended?.result).toBe("green");
    // the pipeline log shows the two tries
    expect(triesIn(pipelineText(c)), `the pipeline log holds no try count; it holds: ${pipelineText(c)}`).toContain(2);
  });

  test("01.3 a read of the main line that fails under load is a git failure, not a missing branch", async () => {
    const c = await setup("b01b");
    expect(git(c.target, "rev-parse", "--verify", "refs/heads/main").trim()).toHaveLength(40);
    const g = fakeGit(c);
    const r = build(c, { ...g.env("all"), WERK_GIT_RETRIES: "2" });
    expect(r.code).not.toBe(0);
    expect(r.text).toMatch(/git failed/i);
    expect(r.text).not.toMatch(/no such branch|no main line|missing branch|has no main/i);
    // every try was made
    expect(g.calls().filter((l) => l.startsWith("start|rev-parse --verify --quiet refs/heads/main")).length).toBe(3);
    // the run is marked to be built again later
    const ended = boardEvents(c).find((e) => e.type === "build_ended") as Record<string, any>;
    const marks = Object.keys(ended).filter((k) => /retry|again|later|outside|infra|transient|rebuild/i.test(k));
    const resultMarks = /retry|again|later|outside|infra|transient|rebuild/i.test(String(ended.result));
    expect(marks.length > 0 || resultMarks, `the build end holds no mark to build again: ${JSON.stringify(ended)}`).toBe(true);
  });

  test("01.5 two worktree additions at the same time both succeed, and a plain error is not tried again", async () => {
    const c = await setup("b01c");
    const g = fakeGit(c);
    const proc = Bun.spawnSync([process.execPath, join(import.meta.dirname, "b01c-run.ts")], {
      cwd: c.dir,
      env: { ...c.env, ...g.env("slow"), WERK_GIT_PAUSE_MS: "1" },
    });
    expect(proc.exitCode, proc.stderr.toString()).toBe(0);
    const { a, b, bad } = JSON.parse(proc.stdout.toString().trim().split("\n").pop() as string);
    expect(a.ok && b.ok).toBe(true);
    const seq = g.calls().filter((l) => l.includes("worktree add")).map((l) => l.split("|")[0]);
    expect(seq).toEqual(["start", "end", "start", "end"]);
    const list = git(c.target, "worktree", "list");
    for (const w of [a, b]) expect(list).toContain(w.worktree.path.replace(/^\/private/, ""));
    expect(bad).toMatchObject({ ok: false, reason: "failed", tries: 1 });
    expect(g.calls().filter((l) => l.startsWith("start|checkout no-such-branch-here"))).toHaveLength(1);
    // the pipeline log shows one try for that command
    expect(triesIn(pipelineText(c)), `the pipeline log holds no try count; it holds: ${pipelineText(c)}`).toContain(1);
  });
});
