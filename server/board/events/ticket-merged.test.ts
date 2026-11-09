import { expect, test } from "bun:test";
import { foldBoard } from "../fold";
import { loadBoardEventTypes } from "../load-events";

await loadBoardEventTypes();
const line = (event: object) => JSON.stringify(event);
const fold = (...events: object[]) => foldBoard(events.map(line).join("\n"));

const planned = { type: "ticket_planned", id: "app/1", title: "T" };
const toBuilding = { type: "ticket_moved", id: "app/1", to: "building" };
const toMerging = { type: "ticket_moved", id: "app/1", to: "merging" };
const merged = { type: "ticket_merged", id: "app/1", commit: "c1", base: "b0", red: [] };

test("a merge of a merging ticket is held and the move to done follows it", () => {
  const folded = fold(planned, toBuilding, toMerging, merged, {
    type: "ticket_moved",
    id: "app/1",
    to: "done",
  });
  expect(folded.setAside).toEqual([]);
  expect(folded.board.tickets.get("app/1")?.column).toBe("done");
});

test("a merge of a ticket that is not merging is refused", () => {
  expect(fold(planned, merged).setAside).toHaveLength(1);
});

test("a merge names its commit, its base and the checks that were red there", () => {
  const bad = [
    { ...merged, commit: "" },
    { ...merged, base: "" },
    { ...merged, red: "test" },
    { ...merged, red: [1] },
  ];
  expect(fold(planned, toBuilding, toMerging, ...bad).setAside).toHaveLength(4);
});
