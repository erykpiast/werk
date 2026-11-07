import { describe, expect, test } from "bun:test";
import { type Event, emptyMap } from "../fold";
import { added } from "./added";
import { quoted } from "./quoted";
import { rootAdded } from "./root-added";

const base = () => {
  const map = emptyMap();
  rootAdded.apply(map, { type: "root_added", id: "what", title: "W", why: "w" });
  added.apply(map, { type: "added", id: "c", kind: "card", title: "C", why: "w", parent: "what" });
  return map;
};

const quote = (extra: Record<string, unknown> = {}): Event => ({
  type: "quoted",
  id: "c:ex0",
  card: "c",
  words: "pick a grid",
  conversation: "chat",
  session: "s1",
  line: 3,
  start: 3,
  end: 14,
  speaker: "person",
  at: "t",
  ...extra,
});

describe("quoted", () => {
  test("folds a decided ghost excerpt with a held supported_by link", () => {
    const map = base();
    expect(quoted.check(map, quote())).toBeUndefined();
    quoted.apply(map, quote());
    expect(map.nodes.get("c:ex0")).toMatchObject({
      kind: "excerpt",
      status: "decided",
      ghost: true,
      quote: { words: "pick a grid", line: 3, start: 3, end: 14, speaker: "person" },
    });
    expect(map.links).toMatchObject([{ from: "c", to: "c:ex0", type: "supported_by" }]);
  });

  const refused: [string, Record<string, unknown>, string][] = [
    ["no id", { id: "" }, "id"],
    ["no card", { card: undefined }, "citing card"],
    ["an unknown card", { card: "zz", id: "zz:ex0" }, "unknown node zz"],
    ["a card that is no card", { card: "o", id: "o:ex0" }, "not a card"],
    ["an id that does not follow the card", { id: "x:ex0" }, "citing card's id"],
    ["a taken id", { id: "c" }, "exists"],
    ["no words", { words: "" }, "words"],
    ["a bad conversation", { conversation: "../x" }, "conversation"],
    ["no session", { session: "" }, "session"],
    ["a negative position", { line: -1 }, "position"],
    ["a fractional span", { start: 1.5 }, "span"],
    ["a span of the wrong length", { end: 15 }, "as long as"],
    ["a bad speaker", { speaker: "tool" }, "speaker"],
    ["no time", { at: undefined }, "time"],
  ];
  for (const [name, extra, rule] of refused) {
    test(`refuses ${name}`, () => {
      const map = base();
      added.apply(map, { type: "added", id: "o", kind: "option", title: "O", why: "w" });
      expect(quoted.check(map, quote(extra))).toContain(rule);
    });
  }
});
