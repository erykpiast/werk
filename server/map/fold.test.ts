import { beforeEach, describe, expect, test } from "bun:test";
import {
  applyEvent,
  checkEvent,
  clearEventTypes,
  type EventType,
  foldLog,
  planWrite,
  registerEventType,
} from "./fold";

const put: EventType = {
  type: "put",
  check: (map, e) => (map.nodes.has(String(e.id)) ? `node ${e.id} exists` : undefined),
  apply: (map, e) =>
    void map.nodes.set(String(e.id), {
      id: String(e.id),
      kind: "card",
      title: String(e.id),
      why: "",
      body: "",
      status: "open",
      ghost: false,
    }),
};

const line = (id: string, type = "put") => JSON.stringify({ type, id });

beforeEach(() => {
  clearEventTypes();
  registerEventType(put);
});

describe("foldLog", () => {
  test("folds every line in order", () => {
    const { map, setAside } = foldLog(`${line("a")}\n${line("b")}\n`);
    expect([...map.nodes.keys()]).toEqual(["a", "b"]);
    expect(setAside).toEqual([]);
  });

  test("sets aside bad lines with their numbers and keeps folding", () => {
    const text = [
      line("a"),
      "{nope",
      "[]",
      JSON.stringify({ id: "x" }),
      line("a"),
      line("z", "other"),
      "",
      line("b"),
    ].join("\n");
    const { map, setAside } = foldLog(text);
    expect([...map.nodes.keys()]).toEqual(["a", "b"]);
    expect(setAside.map((s) => s.line)).toEqual([2, 3, 4, 5, 6]);
    expect(setAside[0]?.rule).toContain("JSON");
    expect(setAside[1]?.rule).toContain("object");
    expect(setAside[2]?.rule).toContain("no type");
    expect(setAside[3]?.rule).toBe("node a exists");
    expect(setAside[4]?.rule).toContain("unknown event type");
  });

  test("an empty log folds to an empty map", () => {
    expect(foldLog("").map.nodes.size).toBe(0);
  });
});

describe("planWrite", () => {
  test("returns the lines when every event passes in order", () => {
    const plan = planWrite(line("a"), [
      { type: "put", id: "b" },
      { type: "put", id: "c" },
    ]);
    expect(plan).toEqual({ ok: true, lines: [line("b"), line("c")] });
  });

  test("an event is checked against the events before it in the same write", () => {
    const plan = planWrite("", [
      { type: "put", id: "b" },
      { type: "put", id: "b" },
    ]);
    expect(plan).toEqual({ ok: false, rule: "event 2 of 2: node b exists" });
  });

  test("a single event names only its rule", () => {
    expect(planWrite(line("a"), [{ type: "put", id: "a" }])).toEqual({
      ok: false,
      rule: "node a exists",
    });
  });
});

test("checkEvent and applyEvent refuse an unregistered type", () => {
  const { map } = foldLog("");
  expect(checkEvent(map, { type: "nope" })).toContain("unknown event type");
  expect(applyEvent(map, { type: "nope" })).toContain("unknown event type");
  expect(applyEvent(map, { type: "put", id: "k" })).toBeUndefined();
  expect(map.nodes.has("k")).toBe(true);
});
