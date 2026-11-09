import { describe, expect, test } from "bun:test";
import { blockingFindings, parseReview, reviewFailureText, reviewPrompt } from "./review";

const one = {
  area: "tests",
  severity: "HIGH",
  file: "a.ts",
  line: 3,
  impact: "a bug hides",
  fix: "add a test",
};

describe("parseReview", () => {
  test("reads findings from a fenced JSON reply", () => {
    const reply = `Here:\n\`\`\`json\n${JSON.stringify({ findings: [one] })}\n\`\`\``;
    expect(parseReview(reply)).toEqual([one]);
  });

  test("keeps an unknown or missing severity as written", () => {
    const found = parseReview(
      JSON.stringify({
        findings: [
          { ...one, severity: "urgent" },
          { ...one, severity: undefined },
        ],
      }),
    );
    expect(found.map((f) => f.severity)).toEqual(["urgent", ""]);
  });

  test("returns none for an unreadable reply, no reply, or a finding with no impact", () => {
    expect(parseReview(undefined)).toEqual([]);
    expect(parseReview("fine")).toEqual([]);
    expect(parseReview('{"findings":"x"}')).toEqual([]);
    expect(parseReview(JSON.stringify({ findings: [{ ...one, impact: "" }, null] }))).toEqual([]);
  });

  test("leaves the line out when it is not a whole number", () => {
    const [found] = parseReview(JSON.stringify({ findings: [{ ...one, line: "x" }] }));
    expect(found?.line).toBeUndefined();
  });
});

describe("blocking", () => {
  test("only CRITICAL and HIGH block", () => {
    const list = ["CRITICAL", "HIGH", "MEDIUM", "LOW", "urgent", "high", ""].map((severity) => ({
      ...one,
      severity,
    }));
    expect(blockingFindings(list).map((f) => f.severity)).toEqual(["CRITICAL", "HIGH"]);
  });

  test("the failure text names each blocking finding and its fix", () => {
    const text = reviewFailureText([one, { ...one, severity: "LOW", impact: "minor" }]);
    expect(text).toContain("a.ts:3");
    expect(text).toContain("a bug hides");
    expect(text).toContain("add a test");
    expect(text).not.toContain("minor");
  });

  test("a finding with no line has no colon in its place", () => {
    const { line: _line, ...bare } = one;
    expect(reviewFailureText([bare])).toContain("at a.ts:");
  });
});

describe("reviewPrompt", () => {
  test("names the five areas and cuts a long diff", () => {
    const prompt = reviewPrompt({ diff: "x".repeat(200_000), ticketText: "title: T" });
    for (const area of [
      "design",
      "maintainability",
      "tests",
      "security and dependencies",
      "performance",
    ]) {
      expect(prompt).toContain(area);
    }
    expect(prompt).toContain("the diff is cut here");
  });
});
