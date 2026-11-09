import { expect, test } from "bun:test";
import { emptyBoard } from "../fold";
import { decisionRecorded } from "./decision-recorded";
import { ticketPlanned } from "./ticket-planned";

const event = {
  type: "decision_recorded",
  id: "s/1",
  question: "q",
  options: [{ label: "x" }, { label: "y", why: "no" }],
  chosen: 1,
  rule: "r",
  why: "w",
  review: "v",
  refines: "a",
  basis: [{ card: "b", why: "takes b" }],
};

function board() {
  const b = emptyBoard();
  ticketPlanned.apply(b, { type: "ticket_planned", id: "s/1", title: "T" });
  return b;
}

test("decisions fold in order, numbered per ticket", () => {
  const b = board();
  expect(decisionRecorded.check(b, event)).toBeUndefined();
  decisionRecorded.apply(b, event);
  decisionRecorded.apply(b, event);
  expect(b.decisions?.map((d) => d.id)).toEqual(["s/1 d1", "s/1 d2"]);
  expect(b.decisions?.[0]).toMatchObject({ chosen: 1, refines: "a" });
});

test("a decision breaks a rule when a field is missing, the place is out of range or the ticket is unknown", () => {
  const b = board();
  expect(decisionRecorded.check(b, { ...event, id: "s/9" })).toContain("no ticket");
  expect(decisionRecorded.check(b, { ...event, review: " " })).toContain("review");
  expect(decisionRecorded.check(b, { ...event, options: [] })).toContain("options");
  expect(decisionRecorded.check(b, { ...event, chosen: 2 })).toContain("place");
  expect(decisionRecorded.check(b, { ...event, basis: [{ card: "b", why: "" }] })).toContain(
    "basis",
  );
});

test("one option needs an unchallenged statement, and the fold keeps it", () => {
  const b = board();
  const one = { ...event, options: [{ label: "x" }], chosen: 0 };
  expect(decisionRecorded.check(b, one)).toContain("one option");
  const stated = { ...one, unchallenged: "no other answer fits" };
  expect(decisionRecorded.check(b, stated)).toBeUndefined();
  decisionRecorded.apply(b, stated);
  expect(b.decisions?.[0]?.unchallenged).toBe("no other answer fits");
});
