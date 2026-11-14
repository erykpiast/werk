// Helpers of the held-out steps of build/21: a real `werk build` or `werk run` with a scripted builder,
// grader, reviewer and arbiter. Every role is one list of replies, one reply per launch.
import { writeFileSync } from "node:fs";
import { foldBoard } from "../server/board/fold";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type Ctx, boardEvents, edit, launches, okReply, pipelineEvents, setup, werk } from "./lib-bind";

export { boardEvents, cleanup, edit, git, launches, okReply, pipelineEvents, werk } from "./lib-bind";
export type { Ctx } from "./lib-bind";

const result = { type: "result", total_cost_usd: 0.1, usage: { input_tokens: 1, output_tokens: 1 } };
export const reply = (...steps: object[]) => [...steps, { event: result }];
export const json = (data: object) => [{ event: { ...result, result: JSON.stringify(data) } }];
export const verdict = (line: string, score: number, gap = "") => ({ line, score, gap });
export const grade = (...verdicts: object[]) => json({ verdicts });
export const PASS = grade(verdict("c1", 4), verdict("card:a", 4), verdict("card:what", 4), verdict("scope", 5));
export const FAILS = grade(verdict("c1", 2, "the sort order is not set"), verdict("card:a", 4), verdict("card:what", 4), verdict("scope", 5));
export const review = (...findings: object[]) => json({ findings });
export const CLEAN = review();

export const SORT = {
  question: "How is the list sorted?",
  options: [
    { label: "by date", why: "newest first" },
    { label: "by name", why: "stable", recommended: true },
  ],
};
export const NEEDS_DECISION = grade(
  { ...verdict("c1", 2, "no card says the sort order"), decision: SORT },
  verdict("card:a", 4), verdict("card:what", 4),
  verdict("scope", 5),
);
export const decidedByName = json({
  verdict: "decided",
  chosen: "by name",
  rule: "Sort the list by name.",
  why: "the recommended option",
  review: "a person wants dates",
  refines: "a",
});

export const ticket = (title: string, criterion: string) => `title: ${title}
cites: a
blocked_by:
stories: 1
touches: thing

## What to build

${title}.

## Acceptance criteria

- [ ] ${criterion}

## Checks

- \`make test\`
`;

export type Roles = { builder: object[][]; grader?: object[][]; reviewer?: object[][]; arbiter?: object[][] };
const many = (replies: object[][], fill: object[]) => [...replies, ...Array.from({ length: 12 }, () => fill)];

export function script(c: Ctx, roles: Roles) {
  writeFileSync(
    c.script,
    JSON.stringify({
      roles: {
        builder: { replies: roles.builder },
        grader: { replies: roles.grader ?? many([], PASS) },
        reviewer: { replies: roles.reviewer ?? many([], CLEAN) },
        arbiter: { replies: roles.arbiter ?? [] },
      },
    }),
  );
}

/** A decided card of the map, made through the command line, so that a decision can refine it. */
export function openCard(c: Ctx, id: string, title: string) {
  for (const args of [
    ["add", id, "--title", title, "--why", "A reason."],
    ["who", id, "me"],
    ["kill", id, "--form", "revisit"],
    ["status", id, "decided"],
    ["accept", id, "--actor", "you"],
  ]) {
    const r = werk(c, ...args);
    if (r.code !== 0) throw new Error(`${args.join(" ")}: ${r.err}${r.out}`);
  }
}

/** A project with ticket app/1 and its scripted roles. */
export async function project(prefix: string, roles: Roles, title = "Sort the list", criterion = "ok.txt exists.") {
  const c = await setup(prefix);
  openCard(c, "a", "A list is shown");
  writeFileSync(join(c.map, "plans", "app", "tickets", "01-thing.md"), ticket(title, criterion));
  script(c, roles);
  return c;
}

export const build = (c: Ctx, cap = "5") => werk(c, "build", "app/1", "--cap", cap);
export const boardNow = (c: Ctx) => foldBoard(readFileSync(join(c.map, "board.jsonl"), "utf8")).board;
export const byRole = (c: Ctx, role: string, type: string) =>
  launches(c).filter((l) => l.role === role && l.type === type);
export const builderTexts = (c: Ctx) => byRole(c, "builder", "message").map((l) => l.text as string);
export const graderTexts = (c: Ctx) => byRole(c, "grader", "message").map((l) => l.text as string);
export const arbiterSteps = (c: Ctx) =>
  [...pipelineEvents(c), ...boardEvents(c)].filter((e) => e.type === "step_started" && e.step === "arbiter");
export const passes = (c: Ctx) => boardEvents(c).filter((e) => e.type === "pass_recorded");
export const causeCmd = (cause: string, line = "c1") =>
  `werk cause app/1 --cause "${cause}" --line ${line} --reason "the card allows it"`;
