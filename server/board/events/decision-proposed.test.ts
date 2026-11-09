import { expect, test } from "bun:test";
import { foldBoard } from "../fold";
import { loadBoardEventTypes } from "../load-events";

await loadBoardEventTypes();
const fold = (...events: object[]) => foldBoard(events.map((e) => JSON.stringify(e)).join("\n"));

const planned = { type: "ticket_planned", id: "s/1", title: "T" };
const decided = {
  type: "decision_recorded",
  id: "s/1",
  question: "Q?",
  options: [{ label: "A" }, { label: "B" }],
  chosen: 0,
  rule: "R.",
  why: "W.",
  review: "V.",
  refines: "a",
  basis: [],
};
const proposed = { type: "decision_proposed", id: "s/1 d1", card: "s-1-d1" };

test("a proposal marks the decision with its card, once", () => {
  expect(fold(planned, decided, proposed).board.decisions?.[0]?.card).toBe("s-1-d1");
  expect(fold(planned, decided, proposed, proposed).setAside).toHaveLength(1);
});

test("a proposal needs a known decision and a card", () => {
  const bad = [
    { ...proposed, id: "s/9 d1" },
    { ...proposed, card: "" },
  ];
  expect(fold(planned, decided, ...bad).setAside).toHaveLength(2);
});
