// Helpers of the held-out steps of build/34: a planned subtree whose Makefile has an e2e target, kept
// held-out steps seeded in the map folder, and reads of the digest that a run opens G2 on.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openBoard } from "../server/board/store";
import { type Ctx, setup } from "./lib-bind";
import { agents, makesFile, type Planned } from "./lib27";

export { boardEvents, cleanup, launches, pipelineEvents, werk } from "./lib-bind";
export type { Ctx } from "./lib-bind";
export { makesFile, runToEnd, ticketText } from "./lib27";

/** The kept steps run through `make e2e E2E_ARGS=held-out/<file>`: the file is a shell script. */
export const E2E = "e2e:\n\t@sh $(E2E_ARGS)\n";
export const TEST_OK = "test:\n\t@ls *.txt >/dev/null 2>&1 || (echo NOT_OK_YET; exit 1)\n";
export const STUCK = "stuck:\n\t@echo STUCK; exit 1\n";

export type SeedStep = { id: string; text: string; script?: string; notRun?: string };

const slug = (ticket: string) => ticket.replace(/[^A-Za-z0-9]+/g, "-");

/** Stores the steps of a ticket and, for each step with a script, its kept test. */
export function seedSteps(c: Ctx, ticket: string, steps: SeedStep[]) {
  mkdirSync(join(c.map, "steps"), { recursive: true });
  writeFileSync(
    join(c.map, "steps", `${slug(ticket)}.json`),
    JSON.stringify({
      ticket,
      steps: steps.map((s) => ({
        id: s.id,
        text: s.text,
        cards: {},
        ...(s.notRun ? { notRun: s.notRun } : {}),
      })),
    }),
  );
  const kept = join(c.map, "held-out-tests", slug(ticket));
  mkdirSync(kept, { recursive: true });
  for (const s of steps) {
    if (s.script !== undefined)
      writeFileSync(join(kept, `${s.id.replace(/[^A-Za-z0-9_-]+/g, "-")}.e2e.ts`), s.script);
  }
}

/** A project with the planned tickets of subtree app and the given Makefile. */
export async function planWith(
  prefix: string,
  makefile: string,
  tickets: Planned[],
  builder: object[] = makesFile,
): Promise<Ctx> {
  const c = await setup(prefix, { tickets: [], makefile });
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

export type Section = { title: string; lines: string[] };
export const gates = (events: Record<string, any>[]) => events.filter((e) => e.type === "gate_opened");

const res = { type: "result", total_cost_usd: 0.1, usage: { input_tokens: 1, output_tokens: 1 } };
const judged = (payload: object) => [{ event: { ...res, result: JSON.stringify(payload) } }];
const many = <T>(item: T) => Array.from({ length: 12 }, () => item);

/** Rewrites the agent script: the builder sessions answer with `builders` in order, then repeat the last. */
export function builders(c: Ctx, replies: object[][]) {
  const list = [...replies, ...Array.from({ length: 10 }, () => replies[replies.length - 1] as object[])];
  writeFileSync(
    c.script,
    JSON.stringify({
      roles: {
        builder: { replies: list },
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
export const touches = (command: string) => [{ run: { command } }, { event: res }];
