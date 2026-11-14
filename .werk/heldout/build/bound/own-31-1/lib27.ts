// Helpers of the held-out steps of build/27: a planned subtree of tickets and a real `werk run` process.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type BoardState, foldBoard } from "../server/board/fold";
import { openBoard } from "../server/board/store";
import { type Ctx, boardEvents, git, main, setup } from "./lib-bind";

export { boardEvents, cleanup, git } from "./lib-bind";
export type { Ctx } from "./lib-bind";

export const ticketText = (
  o: { touches?: string; check?: string } = {},
) => `title: A ticket
cites: a
blocked_by:
stories: 1
touches: ${o.touches ?? ""}

## What to build

Make a text file exist.

## Acceptance criteria

- [ ] A text file exists.

## Checks

- \`make ${o.check ?? "test"}\`
`;

const result = { type: "result", total_cost_usd: 0.1, usage: { input_tokens: 1, output_tokens: 1 } };
const reply = (...steps: object[]) => [...steps, { event: result }];
const judged = (payload: object) => [{ event: { ...result, result: JSON.stringify(payload) } }];
const many = <T>(item: T) => Array.from({ length: 12 }, () => item);
/** A builder that makes a text file named for its own worktree. */
export const makesFile = reply({ run: { command: 'touch "$(basename "$PWD").txt"' } });
export const sleeps = [{ sleep: 60000 }];

export function agents(c: Ctx, builder: object[]) {
  writeFileSync(
    c.script,
    JSON.stringify({
      roles: {
        builder: { replies: many(builder) },
        grader: {
          replies: many(
            judged({
              verdicts: [
                { line: "c1", score: 4, gap: "" },
                { line: "scope", score: 5, gap: "" },
              ],
            }),
          ),
        },
        reviewer: { replies: many(judged({ findings: [] })) },
      },
    }),
  );
}

export type Planned = { n: number; text: string; blockedBy?: number[] };

/** A project with a target repository and the planned tickets of subtree app. */
export async function plan(prefix: string, tickets: Planned[], builder: object[] = makesFile) {
  const c = await setup(prefix, {
    tickets: [],
    makefile:
      "test:\n\t@ls *.txt >/dev/null 2>&1 || (echo NOT_OK_YET; exit 1)\nstuck:\n\t@echo STUCK; exit 1\n",
  });
  agents(c, builder);
  const board = await openBoard(c.map);
  const folder = join(c.map, "plans", "app", "tickets");
  mkdirSync(folder, { recursive: true });
  for (const t of tickets) {
    const blockers = (t.blockedBy ?? []).map((b) => `app/${b}`);
    board.write([
      { type: "ticket_planned", id: `app/${t.n}`, title: "A ticket", blocked_by: blockers },
      ...(blockers.length === 0
        ? []
        : [{ type: "ticket_moved", id: `app/${t.n}`, to: "blocked", reason: `waits on ${blockers.join(", ")}` }]),
    ]);
    writeFileSync(join(folder, `0${t.n}-ticket.md`), t.text);
  }
  return c;
}

export const spawnRun = (c: Ctx, args: string[], extra: Record<string, string> = {}) =>
  Bun.spawn([process.execPath, main, ...args], {
    cwd: c.dir,
    env: { ...c.env, ...extra },
    stdout: "pipe",
    stderr: "pipe",
  });

export async function runToEnd(c: Ctx, args: string[], extra: Record<string, string> = {}) {
  const p = spawnRun(c, args, extra);
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  const code = await p.exited;
  return { code, out, err, pid: p.pid };
}

export const boardNow = (c: Ctx): BoardState =>
  foldBoard(readFileSync(join(c.map, "board.jsonl"), "utf8")).board;
export const columnOf = (c: Ctx, id: string) => boardNow(c).tickets.get(id)?.column;
export const mergedBranches = (c: Ctx) =>
  git(c.target, "branch", "--merged", "main", "--list", "werk-ticket/*");
export const mainHead = (c: Ctx) => git(c.target, "rev-parse", "main").trim();

export async function until(what: string, ok: () => boolean, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (ok()) return;
    await Bun.sleep(50);
  }
  throw new Error(`never reached: ${what}`);
}
