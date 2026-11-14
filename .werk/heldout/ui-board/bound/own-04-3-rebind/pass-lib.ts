// Shared helpers of the held-out tests of the pass records (ui-board/10): a project copied from the base,
// with a target repository, one or more planned tickets, and the scripted fake agent. Build and run
// start this checkout's own command line.
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { env, main, project, until } from "./lib";

export { assert, check, until } from "./lib";

export const result = {
  type: "result",
  total_cost_usd: 0.1,
  usage: { input_tokens: 1, output_tokens: 1 },
};
export const reply = (...steps: object[]) => [...steps, { event: result }];
export const edit = (path: string, content: string) => ({ edit: { path, content } });
export const run = (command: string) => ({ run: { command } });
export const judged = (payload: object) => [{ event: { ...result, result: JSON.stringify(payload) } }];
export const verdict = (line: string, score: number, gap = "") => ({ line, score, gap });
export const many = <T>(item: T, n = 10) => Array.from({ length: n }, () => item);

export const git = (cwd: string, ...args: string[]) => {
  const r = Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd });
  if (r.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr.toString()}`);
  return r.stdout.toString();
};

export const ticketText = (check: string, cites = "app") =>
  [
    "title: Show the thing",
    `cites: ${cites}`,
    "blocked_by: ",
    "stories: 1",
    "touches: ",
    "",
    "## What to build",
    "",
    "Make the thing exist.",
    "",
    "## Acceptance criteria",
    "",
    "- [ ] The thing exists.",
    "",
    "## Checks",
    "",
    `- \`make ${check}\``,
    "",
  ].join("\n");

export type Built = ReturnType<typeof built>;

/** A project from the base, with a target repository whose Makefile is `makefile`, and tickets app/1.. */
export function built(opts: { makefile: string; files?: Record<string, string>; tickets: string[] }) {
  const p = project();
  const work = realpathSync(mkdtempSync(join(tmpdir(), "werk-held-target-")));
  const target = join(work, "target");
  mkdirSync(target);
  git(target, "init", "--quiet", "-b", "main");
  writeFileSync(join(target, "Makefile"), opts.makefile);
  for (const [path, text] of Object.entries(opts.files ?? {})) writeFileSync(join(target, path), text);
  git(target, "add", "-A");
  git(target, "commit", "--quiet", "-m", "base");
  const folder = join(p.dir, ".werk", "plans", "app", "tickets");
  mkdirSync(folder, { recursive: true });
  writeFileSync(
    join(p.dir, ".werk", "plans", "app", "spec.md"),
    "## User stories\n\n1. As a person, I want the thing\n",
  );
  const events: object[] = [{ type: "target_set", path: target }];
  opts.tickets.forEach((text, i) => {
    events.push({ type: "ticket_planned", id: `app/${i + 1}`, title: "Show the thing" });
    writeFileSync(join(folder, `0${i + 1}-thing.md`), text);
  });
  p.append(...events);
  const runWith = (extra: Record<string, string>, ...argv: string[]) => {
    const r = Bun.spawnSync([process.execPath, main, ...argv], {
      cwd: p.dir,
      env: env({ WERK_AGENT_SCRIPT: p.scriptPath, WERK_GIT_PAUSE_MS: "1", ...extra }),
    });
    return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
  };
  const spawnWith = (extra: Record<string, string>, ...argv: string[]) =>
    Bun.spawn([process.execPath, main, ...argv], {
      cwd: p.dir,
      env: env({ WERK_AGENT_SCRIPT: p.scriptPath, WERK_GIT_PAUSE_MS: "1", ...extra }),
      stdout: "pipe",
      stderr: "pipe",
    });
  const passes = () =>
    p
      .events()
      .filter((e) => e.type === "pass_recorded") as Record<string, any>[];
  const done = () => {
    p.done();
    Bun.spawnSync(["rm", "-rf", work]);
  };
  return { ...p, target, runWith, spawnWith, passes, done };
}

export const launches = (b: { scriptPath: string }) =>
  readFileSync(`${b.scriptPath}.launches.jsonl`, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l));

void until;
