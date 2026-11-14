// Helpers of the held-out steps of build/22: a real `werk build` or `werk run` where each builder pass
// costs a set amount, and green tickets with set totals seeded on the board and in the pipeline log.
import { appendFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openBoard } from "../server/board/store";
import { type Ctx, setup, werk } from "./lib-bind";

export { boardEvents, cleanup, launches, pipelineEvents } from "./lib-bind";
export type { Ctx } from "./lib-bind";

const usage = { input_tokens: 1, output_tokens: 1 };
const free = { type: "result", total_cost_usd: 0, usage };
const judged = (payload: object) => [{ event: { ...free, result: JSON.stringify(payload) } }];
/** One builder pass: writes ok.txt and costs `usd`. */
const pass = (usd: number, n: number) => [
  { edit: { path: "ok.txt", content: `pass ${n}\n` } },
  { event: { type: "result", total_cost_usd: usd, usage } },
];
const verdicts = (n: number) =>
  judged({
    verdicts: [
      { line: "c1", score: 2, gap: `the thing is not right yet, round ${n}` },
      { line: "scope", score: 5, gap: "" },
    ],
  });

/** A project whose ticket app/1 builds with one builder pass per cost, every pass graded red. */
export async function costed(prefix: string, costs: number[], extraEnv: Record<string, string> = {}) {
  const c = await setup(prefix, { extraEnv });
  writeFileSync(
    c.script,
    JSON.stringify({
      roles: {
        builder: { replies: costs.map((usd, n) => pass(usd, n)) },
        grader: { replies: Array.from({ length: 20 }, (_, i) => verdicts(i)) },
        reviewer: { replies: Array.from({ length: 20 }, () => judged({ findings: [] })) },
        arbiter: { replies: [] },
      },
    }),
  );
  return c;
}

/** Writes one build of `ticket` that costs `usd` into the board and the pipeline log. */
export async function seedBuild(c: Ctx, ticket: string, build: string, usd: number, ended: string) {
  const board = await openBoard(c.map);
  const events: Record<string, unknown>[] = [];
  if (!board.read().board.tickets.has(ticket)) {
    events.push({ type: "ticket_planned", id: ticket, title: "Seeded" });
  }
  events.push({
    type: "build_started",
    id: ticket,
    build,
    pid: 999999,
    cap: 5,
    stamp: { commit: "seed" },
  });
  events.push({ type: "build_ended", build, result: ended, reason: `seeded ${ended}` });
  board.write(events);
  const at = new Date().toISOString();
  const tokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  const lines = [
    { type: "step_started", run: build, stepId: "s1", step: "builder pass", at },
    { type: "step_ended", run: build, stepId: "s1", at, wallMs: 1, result: "green", cost: { usd, tokens } },
  ];
  appendFileSync(join(c.map, "pipeline.jsonl"), `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
}

export const greens = async (c: Ctx, totals: number[]) => {
  for (const [i, t] of totals.entries()) await seedBuild(c, `seed/${i + 1}`, `seed-b${i + 1}`, t, "green");
};

export const buildCap = (c: Ctx, cap: string) => werk(c, "build", "app/1", "--cap", cap);
