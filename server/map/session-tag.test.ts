import { expect, test } from "bun:test";
import { tagSession } from "./session-tag";

test("adds the tag to every event", () => {
  expect(tagSession([{ type: "a" }, { type: "b" }], "s1")).toEqual([
    { type: "a", session: "s1" },
    { type: "b", session: "s1" },
  ]);
});

test("an event with a session of its own keeps it", () => {
  expect(tagSession([{ type: "a", session: "own" }], "s1")).toEqual([
    { type: "a", session: "own" },
  ]);
});

test("without a tag the events are unchanged", () => {
  const events = [{ type: "a" }];
  expect(tagSession(events, undefined)).toBe(events);
  expect(tagSession(events, "")).toBe(events);
});
