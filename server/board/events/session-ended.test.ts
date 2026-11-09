import { expect, test } from "bun:test";
import { foldBoard } from "../fold";
import { loadBoardEventTypes } from "../load-events";

await loadBoardEventTypes();
const line = (event: object) => JSON.stringify(event);
const started = { type: "session_started", session: "s1", pid: 42, log: "l" };
const ended = { type: "session_ended", session: "s1" };

test("an end marks the started session ended", () => {
  expect(foldBoard([started, ended].map(line).join("\n")).board.sessions?.s1?.ended).toBe(true);
});

test("an end with no start, a second end and an end with no session are set aside", () => {
  const text = [ended, started, ended, ended, { type: "session_ended" }].map(line).join("\n");
  expect(foldBoard(text).setAside.map((s) => s.line)).toEqual([1, 4, 5]);
});
