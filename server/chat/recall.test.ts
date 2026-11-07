import { describe, expect, test } from "bun:test";
import type { StoredLine } from "./chat-log";
import { formatMessage, type RecallOptions, recall } from "./recall";

const lines: StoredLine[] = [
  { n: 0, kind: "tooling", speaker: "person", text: "open card" },
  { n: 1, kind: "spoken", speaker: "person", text: "We bill per Seat" },
  { n: 2, kind: "tool call", speaker: "agent", text: "werk show x" },
  { n: 3, kind: "spoken", speaker: "agent", text: "ok" },
  { n: 4 },
  { n: 5, kind: "spoken", speaker: "person", text: "seat and project" },
];
const options = (extra: Partial<RecallOptions> = {}): RecallOptions => ({
  grep: [],
  context: 0,
  maxChars: 2000,
  tools: false,
  thinking: false,
  ...extra,
});
const ns = (found: StoredLine[]) => found.map((l) => l.n);

describe("recall", () => {
  test("hides tool lines, tooling lines and unreadable lines by default", () => {
    expect(ns(recall(lines, options()))).toEqual([1, 3, 5]);
  });

  test("tools and thinking show their lines", () => {
    expect(ns(recall(lines, options({ tools: true })))).toEqual([1, 2, 3, 5]);
    expect(ns(recall(lines, options({ thinking: true })))).toEqual([0, 1, 3, 5]);
  });

  test("grep terms are case-insensitive and all must match", () => {
    expect(ns(recall(lines, options({ grep: ["seat"] })))).toEqual([1, 5]);
    expect(ns(recall(lines, options({ grep: ["SEAT", "project"] })))).toEqual([5]);
  });

  test("context adds the messages on each side", () => {
    expect(ns(recall(lines, options({ grep: ["ok"], context: 1 })))).toEqual([1, 3, 5]);
  });

  test("tail keeps the last messages; zero keeps none", () => {
    expect(ns(recall(lines, options({ tail: 2 })))).toEqual([3, 5]);
    expect(recall(lines, options({ tail: 0 }))).toEqual([]);
  });

  test("max-chars cuts a long message", () => {
    expect(recall(lines, options({ maxChars: 3 }))[0]?.text).toBe("We …");
  });

  test("a message prints with its position, speaker and kind label", () => {
    expect(formatMessage(lines[1] as StoredLine)).toBe("1 person: We bill per Seat");
    expect(formatMessage(lines[2] as StoredLine)).toBe("2 agent: [tool call] werk show x");
    expect(formatMessage({ n: 9 })).toBe("9 ?: ");
  });
});
