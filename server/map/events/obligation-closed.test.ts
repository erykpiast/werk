import { expect, test } from "bun:test";
import { emptyMap } from "../fold";
import { obligationClosed } from "./obligation-closed";
import { obligationOpened } from "./obligation-opened";

function mapWithCard(status: string, ghost = false) {
  const map = emptyMap();
  obligationOpened.apply(map, {
    type: "obligation_opened",
    id: "o1",
    build: "b",
    ticket: "t",
    cards: [],
  });
  map.nodes.set("a", { id: "a", kind: "card", status, ghost } as never);
  return map;
}

test("a followed record closes the obligation and names the cards", () => {
  const map = mapWithCard("decided");
  const event = { type: "obligation_closed", id: "o1", how: "followed", cards: ["a"] };
  expect(obligationClosed.check(map, event)).toBeUndefined();
  obligationClosed.apply(map, event);
  expect(map.obligations?.o1?.closed).toEqual({ how: "followed", cards: ["a"] });
  expect(obligationClosed.check(map, event)).toContain("already closed");
});

test("a followed record refuses an unknown, ghost or undecided card, and an unknown obligation", () => {
  const event = { type: "obligation_closed", id: "o1", how: "followed" };
  expect(obligationClosed.check(mapWithCard("decided"), { ...event, cards: ["nope"] })).toContain(
    "#nope",
  );
  expect(
    obligationClosed.check(mapWithCard("decided", true), { ...event, cards: ["a"] }),
  ).toContain("#a");
  expect(obligationClosed.check(mapWithCard("open"), { ...event, cards: ["a"] })).toContain(
    "not decided",
  );
  expect(obligationClosed.check(mapWithCard("decided"), { ...event, cards: [] })).toContain(
    "at least one",
  );
  expect(
    obligationClosed.check(mapWithCard("decided"), { ...event, id: "zz", cards: ["a"] }),
  ).toContain("no obligation");
});

test("a decision closes the obligation with any card list", () => {
  const map = mapWithCard("open");
  const event = { type: "obligation_closed", id: "o1", how: "decided", cards: ["a"] };
  expect(obligationClosed.check(map, event)).toBeUndefined();
  expect(obligationClosed.check(map, { ...event, how: "x" })).toContain("followed or decided");
});
