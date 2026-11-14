// Held-out helpers of the second binding: the lib-bind project, plus a passing grader and a clean
// reviewer scripted for every build, because a build now grades and reviews each green pass.
import { readFileSync, writeFileSync } from "node:fs";
import { setup as baseSetup, type Ctx } from "./lib-bind";

export * from "./lib-bind";

const res = { type: "result", total_cost_usd: 0.1, usage: { input_tokens: 1, output_tokens: 1 } };
export const gradeReply = (...verdicts: object[]) => [
  { event: { ...res, result: JSON.stringify({ verdicts }) } },
];
export const PASS_GRADE = gradeReply({ line: "c1", score: 4, gap: "" }, { line: "scope", score: 5, gap: "" });
export const CLEAN_REVIEW = [{ event: { ...res, result: JSON.stringify({ findings: [] }) } }];
const many = (reply: object[]) => Array.from({ length: 12 }, () => reply);

/** Adds the roles the script lacks: a grader that passes and a reviewer with no finding. */
export function addRoles(c: Ctx, extra: Record<string, { replies: object[][] }> = {}) {
  const script = JSON.parse(readFileSync(c.script, "utf8"));
  script.roles.grader ??= { replies: many(PASS_GRADE) };
  script.roles.reviewer ??= { replies: many(CLEAN_REVIEW) };
  Object.assign(script.roles, extra);
  writeFileSync(c.script, JSON.stringify(script));
}

export async function setup(prefix: string, opts: Parameters<typeof baseSetup>[1] = {}): Promise<Ctx> {
  const c = await baseSetup(prefix, opts);
  addRoles(c);
  return c;
}
