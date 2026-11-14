// Held-out steps of build/16: the reviewer of a green pass, at the command line with the scripted agent.
import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import {
  boardEvents,
  type Ctx,
  cleanup,
  edit,
  launches,
  okReply,
  pipelineText,
  setup,
  werk,
} from "./lib-bind";

setDefaultTimeout(120000);
afterAll(cleanup);

const res = (extra: Record<string, unknown> = {}) => ({
  type: "result",
  total_cost_usd: 0.1,
  usage: { input_tokens: 1, output_tokens: 1 },
  ...extra,
});
const verdict = (line: string, score: number, gap = "") => ({ line, score, gap });
const grade = (...verdicts: object[]) => [{ event: res({ result: JSON.stringify({ verdicts }) }) }];
const PASS = grade(verdict("c1", 4), verdict("scope", 5));
const passing = Array.from({ length: 8 }, () => PASS);
const finding = (severity: string, area = "design", impact = "the cost grows") => ({
  area,
  severity,
  file: "ok.txt",
  line: 1,
  impact,
  fix: "split it",
});
const review = (...findings: object[]) => [
  { event: res({ result: JSON.stringify({ findings }) }) },
];

async function build(
  prefix: string,
  builder: object[][],
  reviewer: object[][],
  grader: object[][] = passing,
  extra: string[] = [],
) {
  const c = await setup(prefix, { builder });
  const { writeFileSync } = await import("node:fs");
  writeFileSync(
    c.script,
    JSON.stringify({
      roles: {
        builder: { replies: builder },
        grader: { replies: grader },
        reviewer: { replies: reviewer },
      },
    }),
  );
  const run = werk(c, "build", "app/1", ...extra);
  return { c, run };
}
const passes = (c: Ctx) => boardEvents(c).filter((e) => e.type === "pass_recorded");
const msgs = (c: Ctx, role: string) =>
  launches(c).filter((l) => l.type === "message" && l.role === role) as { text: string }[];
const reviewerLaunches = (c: Ctx) =>
  launches(c).filter((l) => l.type === "launch" && l.role === "reviewer");

describe("build/16", () => {
  test("16.1 a red check gets no review and the next brief holds the failed check", async () => {
    const { c } = await build("b16-1", [okReply(), okReply()], [], passing, ["--cap", "2"]);
    const [first] = passes(c);
    expect(first?.result).toBe("red");
    expect(reviewerLaunches(c)).toHaveLength(0);
    expect(pipelineText(c)).not.toContain("reviewer");
    const b = msgs(c, "builder");
    expect(b.length).toBeGreaterThanOrEqual(2);
    expect(b[1]?.text).toContain("make test");
    expect(b[1]?.text).toContain("make test failed");
  });

  test("16.2 a HIGH finding fails the pass and the next brief holds it", async () => {
    const { c } = await build(
      "b16-2",
      [okReply(edit("ok.txt", "yes\n")), okReply()],
      [review(finding("HIGH", "security and dependencies", "the token leaks")), review()],
    );
    const [first] = passes(c);
    expect(first?.result).toBe("red");
    expect(first?.review.findings[0]).toEqual({
      area: "security and dependencies",
      severity: "HIGH",
      file: "ok.txt",
      line: 1,
      impact: "the token leaks",
      fix: "split it",
    });
    const next = msgs(c, "builder")[1]?.text ?? "";
    const at = next.indexOf("## Last failure");
    expect(at).toBeGreaterThanOrEqual(0);
    const after = next.slice(at + 3);
    const section = after.slice(0, after.indexOf("\n## ") < 0 ? undefined : after.indexOf("\n## "));
    expect(section).toContain("the token leaks");
    expect(section).toContain("split it");
    const [launch] = reviewerLaunches(c);
    expect(launch?.env.WERK_AGENT_ROLE).toBe("reviewer");
    expect(launch?.args).toContain("--allowedTools");
    expect(launch?.args.join(" ")).not.toContain("Edit");
    expect(pipelineText(c)).toContain("reviewer");
  });

  test("16.3 MEDIUM and unknown severities are recorded and do not block", async () => {
    const { c } = await build(
      "b16-3",
      [okReply(edit("ok.txt", "yes\n"))],
      [review(finding("MEDIUM", "maintainability"), finding("urgent"))],
    );
    const records = passes(c);
    expect(records).toHaveLength(1);
    expect(records[0]?.result).toBe("green");
    expect(records[0]?.review.findings.map((f: any) => f.severity)).toEqual(["MEDIUM", "urgent"]);
    const ended = boardEvents(c).find((e) => e.type === "build_ended");
    expect(ended?.result).toBe("green");
    expect(msgs(c, "builder")).toHaveLength(1);
  });

  test("16.4 two blocking reviews, then a green third pass with no third reviewer", async () => {
    const { c } = await build(
      "b16-4",
      [okReply(edit("ok.txt", "yes\n")), okReply(), okReply()],
      [review(finding("CRITICAL")), review(finding("HIGH")), review(finding("HIGH"))],
    );
    expect(passes(c).map((p) => p.result)).toEqual(["red", "red", "green"]);
    expect(boardEvents(c).find((e) => e.type === "build_ended")?.result).toBe("green");
    expect(reviewerLaunches(c)).toHaveLength(2);
    expect(passes(c)[2]?.review).toBeUndefined();
  });
});
