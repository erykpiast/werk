import { expect, test } from "bun:test";
import { choose, hashItems, slashItems, triggerAt } from "./composer-menu";
import type { IndexNode } from "./header-index";

const node = (id: string, title: string, kind = "card"): IndexNode => ({
  id,
  kind,
  title,
  why: "",
  finding: "",
  status: "decided",
  stale: false,
  postponed: false,
});

test("a slash or hash at the start or after whitespace opens a menu", () => {
  expect(triggerAt("/re", 3)).toMatchObject({ kind: "/", start: 0, text: "re" });
  expect(triggerAt("see #ho", 7)).toMatchObject({ kind: "#", start: 4, text: "ho" });
  expect(triggerAt("a\n/", 3)).toMatchObject({ kind: "/", start: 2, text: "" });
});

test("a path, inline code or a second trigger in the word opens none", () => {
  expect(triggerAt("/src/app", 8)).toBeUndefined();
  expect(triggerAt("`/re", 4)).toBeUndefined();
  expect(triggerAt("#a#b", 4)).toBeUndefined();
  expect(triggerAt("/a`", 3)).toBeUndefined();
  expect(triggerAt("a/b", 3)).toBeUndefined();
  expect(triggerAt("plain", 5)).toBeUndefined();
  expect(triggerAt("", 0)).toBeUndefined();
  expect(triggerAt("/re done", 8)).toBeUndefined();
});

test("the word ends at the caret for detection and at the next space for replacement", () => {
  const t = triggerAt("/re more", 2);
  expect(t).toMatchObject({ text: "r", start: 0, end: 3 });
});

test("the slash menu lists commands that start with the text, case ignored", () => {
  const names = ["review", "Init", "compact"];
  expect(slashItems(names, "")).toEqual(names);
  expect(slashItems(names, "RE")).toEqual(["review"]);
  expect(slashItems(names, "x")).toEqual([]);
});

test("the hash menu lists ids first, then titles, and nothing for a bare hash", () => {
  const nodes = [
    node("how-stack", "Client stack"),
    node("how", "Build rules"),
    node("what", "The how of things"),
    node("how:opt0", "other", "option"),
  ];
  expect(hashItems(nodes, "")).toEqual([]);
  expect(hashItems(nodes, "how").map((n) => n.id)).toEqual([
    "how",
    "how-stack",
    "how:opt0",
    "what",
  ]);
  expect(hashItems(nodes, "client").map((n) => n.id)).toEqual(["how-stack"]);
});

test("the hash menu stops at the search limit", () => {
  const nodes = Array.from({ length: 20 }, (_, i) => node(`c${i}`, "t"));
  expect(hashItems(nodes, "c")).toHaveLength(12);
});

test("a choice writes the trigger, the name and one space, and puts the caret after it", () => {
  const draft = "see #how now";
  const t = triggerAt(draft, 8);
  if (!t) throw new Error("no trigger");
  expect(choose(draft, t, "how-stack")).toEqual({ draft: "see #how-stack now", caret: 15 });
  const end = triggerAt("#how", 4);
  if (!end) throw new Error("no trigger");
  expect(choose("#how", end, "how")).toEqual({ draft: "#how ", caret: 5 });
});
