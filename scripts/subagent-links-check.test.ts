import { describe, expect, test } from "bun:test";
import { judgeLinks } from "./subagent-links-check";

const shipped = { "test-scope": "/r/server/agent/subagents/test-scope.md" };

describe("judgeLinks", () => {
  test("passes a link to the shipped file", () => {
    const entries = { "test-scope": { kind: "link", resolved: shipped["test-scope"] } } as const;
    expect(judgeLinks(shipped, entries)).toEqual([]);
  });

  test("names a subagent with no entry", () => {
    expect(judgeLinks(shipped, {})[0]).toContain("test-scope: no entry");
  });

  test("names a subagent whose entry is a plain file", () => {
    expect(judgeLinks(shipped, { "test-scope": { kind: "file" } })[0]).toContain("plain file");
  });

  test("names a subagent whose link points elsewhere", () => {
    const entries = { "test-scope": { kind: "link", resolved: "/other.md" } } as const;
    expect(judgeLinks(shipped, entries)[0]).toContain("points to /other.md");
  });

  test("ignores a subagent that only development uses", () => {
    expect(judgeLinks({}, { dev: { kind: "file" } })).toEqual([]);
  });
});
