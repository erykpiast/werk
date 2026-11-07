import { expect, test } from "bun:test";
import {
  countsOf,
  type IndexNode,
  MAX_RESULTS,
  pathTo,
  search,
  visibleSegments,
} from "./header-index";

const node = (id: string, extra: Partial<IndexNode> = {}): IndexNode => ({
  id,
  kind: "card",
  title: id.toUpperCase(),
  why: "",
  finding: "",
  status: "decided",
  stale: false,
  postponed: false,
  ...extra,
});

const tree = [
  node("what"),
  node("a", { parent: "what" }),
  node("b", { parent: "a" }),
  node("c", { parent: "b" }),
  node("d", { parent: "c" }),
];

test("the path runs from Home to the card", () => {
  const path = pathTo(tree, "d");
  expect(path.map((s) => (s.kind === "home" ? "Home" : s.id))).toEqual([
    "Home",
    "what",
    "a",
    "b",
    "c",
    "d",
  ]);
  expect(pathTo(tree, undefined)).toEqual([{ kind: "home" }]);
  expect(pathTo(tree, "nope")).toEqual([
    { kind: "home" },
    { kind: "card", id: "nope", title: "nope" },
  ]);
});

test("a loop in the parents ends the path", () => {
  const loop = [node("x", { parent: "y" }), node("y", { parent: "x" })];
  expect(pathTo(loop, "x").length).toBe(3);
});

test("the line keeps two segments, or three on a wide pane, and marks the hidden rest", () => {
  const path = pathTo(tree, "d");
  expect(visibleSegments(path, false)).toMatchObject({ hidden: true });
  expect(visibleSegments(path, false).shown.length).toBe(2);
  expect(visibleSegments(path, true).shown.length).toBe(3);
  expect(visibleSegments(pathTo(tree, "a"), true)).toMatchObject({ hidden: false });
});

test("a hash query lists the exact id first, then the prefix, then the contains", () => {
  const nodes = [node("xhow"), node("how-stack"), node("how"), node("show")];
  expect(search(nodes, "#how").map((n) => n.id)).toEqual(["how", "how-stack", "xhow", "show"]);
  expect(search(nodes, "#").length).toBe(0);
  expect(search(nodes, "#HOW")[0]?.id).toBe("how");
});

test("a hash query matches ids only", () => {
  expect(search([node("a", { title: "how" })], "#how")).toEqual([]);
});

test("a word query matches id, title, reason or finding, ignoring case, at most twelve", () => {
  const nodes = [
    node("p", { why: "Needs Retry" }),
    node("q", { kind: "source", finding: "a retry test" }),
    node("r", { title: "retry" }),
    node("retry-id"),
    node("zzz"),
  ];
  expect(search(nodes, " RETRY ").map((n) => n.id)).toEqual(["p", "q", "r", "retry-id"]);
  const many = Array.from({ length: 30 }, (_, i) => node(`m${i}`));
  expect(search(many, "m").length).toBe(MAX_RESULTS);
  expect(search(many, "  ")).toEqual([]);
});

test("the counts list the total, the dots and the rings, and leave zeros out", () => {
  const r = {
    cards: 5,
    open: 1,
    proto: 0,
    decided: 4,
    unchallenged: 2,
    stale: 0,
    postponed: 1,
    paused: 1,
  };
  const rows = countsOf(r);
  expect(rows.map((c) => [c.key, c.n])).toEqual([
    ["cards", 5],
    ["open", 1],
    ["decided", 4],
    ["unchallenged", 2],
    ["postponed", 2],
  ]);
  expect(rows.find((c) => c.key === "unchallenged")?.title).toContain("2 of 4");
  expect(countsOf({ ...r, cards: 0 })).toEqual([]);
  expect(countsOf(undefined)).toEqual([]);
});
