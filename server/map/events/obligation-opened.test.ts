import { expect, test } from "bun:test";
import { emptyMap } from "../fold";
import { obligationOpened } from "./obligation-opened";

const open = {
  type: "obligation_opened",
  id: "build-b1",
  build: "b1",
  ticket: "app/1",
  cards: ["a", "b"],
};

test("an obligation is kept by id, names its build, ticket and cards, and shows on no node", () => {
  const map = emptyMap();
  expect(obligationOpened.check(map, open)).toBeUndefined();
  obligationOpened.apply(map, open);
  expect(map.obligations).toEqual({
    "build-b1": { build: "b1", ticket: "app/1", cards: ["a", "b"] },
  });
  expect(map.nodes.size).toBe(0);
});

test("an obligation that is open already, or lacks a field, breaks a rule", () => {
  const map = emptyMap();
  obligationOpened.apply(map, open);
  expect(obligationOpened.check(map, open)).toContain("already open");
  expect(obligationOpened.check(map, { ...open, id: "" })).toContain("id");
  expect(obligationOpened.check(map, { ...open, id: "x", build: "" })).toContain("build");
  expect(obligationOpened.check(map, { ...open, id: "x", ticket: 1 })).toContain("ticket");
  expect(obligationOpened.check(map, { ...open, id: "x", cards: [1] })).toContain("card ids");
  expect(obligationOpened.check(map, { ...open, id: "x", cards: "a" })).toContain("card ids");
});
