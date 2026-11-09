import { expect, test } from "bun:test";
import { emptyBoard } from "../fold";
import { causeNamed } from "./cause-named";
import { questionKept } from "./question-kept";
import { rulingRecorded } from "./ruling-recorded";
import { ticketPlanned } from "./ticket-planned";

function board() {
  const b = emptyBoard();
  ticketPlanned.apply(b, { type: "ticket_planned", id: "s/1", title: "T" });
  return b;
}

test("a named cause folds with its lines and refuses a cause that is not named in the card", () => {
  const b = board();
  const event = {
    type: "cause_named",
    id: "s/1",
    build: "b",
    cause: "false finding",
    reason: "r",
    lines: ["c1"],
  };
  expect(causeNamed.check(b, event)).toBeUndefined();
  causeNamed.apply(b, event);
  expect(b.causes).toEqual([
    { ticket: "s/1", build: "b", cause: "false finding", reason: "r", lines: ["c1"] },
  ]);
  expect(causeNamed.check(b, { ...event, cause: "bad luck" })).toContain("false finding");
  expect(causeNamed.check(b, { ...event, reason: " " })).toContain("reason");
  expect(causeNamed.check(b, { ...event, id: "s/9" })).toContain("no ticket");
});

test("a ruling folds in order and is waive or uphold", () => {
  const b = board();
  const event = {
    type: "ruling_recorded",
    id: "s/1",
    build: "b",
    line: "c1",
    ruling: "waive",
    reason: "r",
  };
  expect(rulingRecorded.check(b, event)).toBeUndefined();
  rulingRecorded.apply(b, event);
  expect(b.rulings?.[0]).toMatchObject({ line: "c1", ruling: "waive" });
  expect(rulingRecorded.check(b, { ...event, ruling: "skip" })).toContain("waive or uphold");
  expect(rulingRecorded.check(b, { ...event, line: "" })).toContain("line");
});

test("a kept question folds with its options and needs a reason", () => {
  const b = board();
  const event = {
    type: "question_kept",
    id: "s/1",
    build: "b",
    question: "q",
    options: [{ label: "x" }],
    reason: "r",
  };
  expect(questionKept.check(b, event)).toBeUndefined();
  questionKept.apply(b, event);
  expect(b.questions?.[0]).toMatchObject({ question: "q", reason: "r" });
  expect(questionKept.check(b, { ...event, reason: "" })).toContain("reason");
  expect(questionKept.check(b, { ...event, options: [{}] })).toContain("label");
});
