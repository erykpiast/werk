import { expect, test } from "bun:test";
import { foldBoard } from "../fold";
import { loadBoardEventTypes } from "../load-events";

await loadBoardEventTypes();
const line = (event: object) => JSON.stringify(event);
const started = { type: "session_started", session: "s1", pid: 42, log: "sessions/s1.jsonl" };

test("records the process and the session log of a session", () => {
  expect(foldBoard(line(started)).board.sessions).toEqual({
    s1: { pid: 42, log: "sessions/s1.jsonl", ended: false },
  });
});

test("a second start of one session is set aside", () => {
  expect(foldBoard([started, started].map(line).join("\n")).setAside.map((s) => s.line)).toEqual([
    2,
  ]);
});

test("a start needs its session, its process and its log", () => {
  const bad = [
    { type: "session_started", pid: 1, log: "l" },
    { ...started, pid: 0 },
    { ...started, log: "" },
  ];
  expect(foldBoard(bad.map(line).join("\n")).setAside).toHaveLength(3);
});

test("a start may name the ticket it builds, and the name must be a string", () => {
  const named = { ...started, session: "s2", ticket: "t/1" };
  expect(foldBoard(line(named)).board.sessions?.s2?.ticket).toBe("t/1");
  expect(foldBoard(line({ ...started, ticket: "" })).setAside).toHaveLength(1);
  expect(foldBoard(line({ ...started, ticket: 5 })).setAside).toHaveLength(1);
});
