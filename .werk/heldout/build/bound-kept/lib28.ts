// Helpers of the held-out steps of build/28: a target repository whose check and builder are small shell scripts
// that wait on files and on the main line, so each merge happens in an order the test sets.
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { foldBoard } from "../server/board/fold";
import { openBoard } from "../server/board/store";
import { type Ctx, boardEvents, git, launches, made, setup, werk } from "./lib-bind";

export { boardEvents, cleanup, git, launches } from "./lib-bind";
export type { Ctx } from "./lib-bind";
export { runToEnd, spawnRun, until } from "./lib27";

const result = { type: "result", total_cost_usd: 0.1, usage: { input_tokens: 1, output_tokens: 1 } };
const judged = (payload: object) => [{ event: { ...result, result: JSON.stringify(payload) } }];
const many = <T>(item: T) => Array.from({ length: 80 }, () => item);

export type T28 = { n: number; title: string; touches: string; blockedBy?: number[] };

const ticketFile = (t: T28, cites: string) => `title: ${t.title}
cites: ${cites}
blocked_by:
stories: 1
touches: ${t.touches}

## What to build

Make the change of ${t.title}.

## Acceptance criteria

- [ ] The change of ${t.title} is on the main line.

## Checks

- \`make test\`
`;

const PRELUDE = (flags: string) => `FLAGS='${flags}'
br=$(git rev-parse --abbrev-ref HEAD)
wait_for() { i=0; while ! eval "$1"; do i=$((i+1)); if [ "$i" -gt 1800 ]; then echo "TIMEOUT waiting for: $1"; exit 1; fi; sleep 0.1; done; }
`;

export type Project28 = Ctx & { flags: string };

/**
 * A project whose target repository holds `files`, whose `make test` runs `check` and whose scripted builder
 * runs `build`. Both are shell text that starts with $br (the branch of the tree) and $FLAGS (a scratch folder).
 */
export async function project28(
  prefix: string,
  o: { files: Record<string, string>; tickets: T28[]; check: string; build: string; cites?: string[] },
): Promise<Project28> {
  const flags = realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-f28-")));
  made.push(flags);
  writeFileSync(join(flags, "check.sh"), `${PRELUDE(flags)}${o.check}\n`);
  writeFileSync(join(flags, "build.sh"), `${PRELUDE(flags)}${o.build}\n`);
  const c = (await setup(prefix, {
    tickets: [],
    makefile: `test:\n\t@sh ${flags}/check.sh\n`,
    extraEnv: { WERK_BUILD_PARALLEL: "4", WERK_SILENCE_MS: "600000" },
  })) as Project28;
  c.flags = flags;
  for (const [name, text] of Object.entries(o.files)) writeFileSync(join(c.target, name), text);
  git(c.target, "add", "-A");
  git(c.target, "commit", "--quiet", "-m", "files");

  const cites = o.cites ?? ["a", "b"];
  for (const id of cites) {
    for (const argv of [
      ["add", id, "--title", id, "--why", "w", "--parent", "what", "--who", "me"],
      ["accept", id, "--actor", "you"],
      ["kill", id, "--form", "revisit"],
      ["status", id, "decided"],
    ]) {
      const r = werk(c, ...argv);
      if (r.code !== 0) throw new Error(`${argv.join(" ")}: ${r.err}${r.out}`);
    }
  }

  writeFileSync(
    c.script,
    JSON.stringify({
      roles: {
        builder: { replies: many([{ run: { command: `sh ${flags}/build.sh` } }, { event: result }]) },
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

  const board = await openBoard(c.map);
  const folder = join(c.map, "plans", "app", "tickets");
  mkdirSync(folder, { recursive: true });
  for (const t of o.tickets) {
    const blockers = (t.blockedBy ?? []).map((b) => `app/${b}`);
    board.write([
      { type: "ticket_planned", id: `app/${t.n}`, title: t.title, blocked_by: blockers },
      ...(blockers.length === 0
        ? []
        : [{ type: "ticket_moved", id: `app/${t.n}`, to: "blocked", reason: `waits on ${blockers.join(", ")}` }]),
    ]);
    writeFileSync(join(folder, `${String(t.n).padStart(2, "0")}-ticket.md`), ticketFile(t, cites.join(", ")));
  }
  return c;
}

export const flag = (c: Project28, name: string) => writeFileSync(join(c.flags, name), "");
export const flagText = (c: Project28, name: string) => {
  try {
    return readFileSync(join(c.flags, name), "utf8");
  } catch {
    return "";
  }
};
export const boardOf = (c: Ctx) => foldBoard(readFileSync(join(c.map, "board.jsonl"), "utf8")).board;
export const column = (c: Ctx, id: string) => boardOf(c).tickets.get(id)?.column;
/** The moves of one ticket in the order the board holds them. */
export const movesOf = (c: Ctx, id: string) =>
  boardEvents(c)
    .filter((e) => e.type === "ticket_moved" && e.id === id)
    .map((e) => ({ to: e.to as string, reason: String(e.reason ?? "") }));
export const mergedOrder = (c: Ctx) => boardEvents(c).filter((e) => e.type === "ticket_merged").map((e) => e.id as string);
export const mainFile = (c: Ctx, name: string) => git(c.target, "show", `main:${name}`);
export const builderBriefs = (c: Ctx) =>
  launches(c).filter((l) => l.type === "message" && l.role === "builder").map((l) => l.text as string);
