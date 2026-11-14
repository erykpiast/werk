import { describe, expect, test } from "bun:test";
import {
  type Action,
  EMPTY,
  endLine,
  groupParts,
  nearBottom,
  type Part,
  reduce,
  secondsNow,
  splitImages,
  stateLabel,
  type Thread,
  type Turn,
  turnsOfLog,
} from "./chat-thread";

const run = (actions: Action[], from: Thread = EMPTY) => actions.reduce(reduce, from);
const ev = (kind: string, data: unknown, at = 0): Action => ({ type: "event", kind, data, at });
const block = (turn: string, id: string, text: string, kind = "text") =>
  ev("chat-block", { turn, id, block: kind, text });

test("the turns worked example: part 2 of reply A lands above message B, and B's mark goes when it starts", () => {
  let t = run([
    { type: "send", turn: "a", text: "A" },
    ev("chat-turn-start", { turn: "a" }),
    block("a", "m:0", "part 1"),
    { type: "send", turn: "b", text: "B" },
  ]);
  expect(t.turns.map((x) => [x.name, x.status])).toEqual([
    ["a", "running"],
    ["b", "waiting"],
  ]);
  t = run([block("a", "m:1", "part 2")], t);
  expect(t.turns[0]?.parts.map((p) => p.text)).toEqual(["part 1", "part 2"]);
  expect(t.turns[1]?.parts).toEqual([]);
  t = run(
    [
      ev("chat-turn-end", { turn: "a", durationMs: 12000, costUsd: 0.04 }),
      ev("chat-turn-start", { turn: "b" }),
    ],
    t,
  );
  expect(t.turns.map((x) => x.status)).toEqual(["ended", "running"]);
  expect(t.turns[0]?.end).toEqual({ durationMs: 12000, costUsd: 0.04 });
  expect(t.running).toBe(true);
});

test("a finished block replaces its streamed form", () => {
  const t = run([
    { type: "send", turn: "a", text: "hi" },
    ev("chat-turn-start", { turn: "a" }),
    ev("chat-status", { turn: "a", state: "writing", seconds: 1, tokens: 3 }),
    ev("chat-token", { turn: "a", id: "m:0", text: "Hel" }),
    ev("chat-token", { turn: "a", id: "m:0", text: "lo" }),
  ]);
  expect(t.turns[0]?.parts).toEqual([{ id: "m:0", kind: "text", text: "Hello", streaming: true }]);
  const done = run([block("a", "m:0", "Hello!")], t);
  expect(done.turns[0]?.parts).toEqual([
    { id: "m:0", kind: "text", text: "Hello!", streaming: false },
  ]);
});

test("a token during thinking streams as a thinking part", () => {
  const t = run([
    ev("chat-turn-start", { turn: "a" }),
    ev("chat-token", { turn: "a", id: "m:0", text: "hmm" }),
  ]);
  expect(t.turns[0]?.parts[0]?.kind).toBe("thinking");
});

test("a status sets the header, and a turn end clears it", () => {
  let t = run([ev("chat-status", { turn: "a", state: "writing", seconds: 4, tokens: 90 }, 5)]);
  expect(t.running).toBe(true);
  expect(t.activity).toEqual({ state: "writing", seconds: 4, tokens: 90, at: 5 });
  t = run([ev("chat-turn-end", { turn: "a", durationMs: 0, costUsd: 0, error: "boom" })], t);
  expect(t.running).toBe(false);
  expect(t.activity).toBeUndefined();
  expect(t.turns[0]?.end?.error).toBe("boom");
});

test("an event for an unknown turn opens a turn at the bottom, and a broken event is ignored", () => {
  const t = run([{ type: "send", turn: "a", text: "A" }, block("srv-1", "x:0", "on its own")]);
  expect(t.turns.map((x) => x.name)).toEqual(["a", "srv-1"]);
  expect(t.turns[1]?.text).toBeUndefined();
  const same = run(
    [
      ev("chat-block", { turn: "a", id: 1, text: "x", block: "text" }),
      ev("chat-block", { turn: "a", id: "i", text: "x", block: "weird" }),
      ev("chat-status", { turn: "a", state: "napping" }),
      ev("chat-token", { turn: "a", id: "i" }),
      ev("chat-other", { turn: "a" }),
      ev("chat-block", "nope"),
    ],
    t,
  );
  expect(same).toEqual(t);
});

test("a refused send leaves the thread", () => {
  const t = run([
    { type: "send", turn: "a", text: "A" },
    { type: "refused", turn: "a" },
  ]);
  expect(t.turns).toEqual([]);
});

test("a read draws the log, keeps waiting turns the server still holds, and sets the header", () => {
  const messages = [
    { n: 0, speaker: "person" as const, kind: "spoken", text: "q" },
    { n: 1, speaker: "agent" as const, kind: "spoken", text: "a" },
    { n: 2, speaker: "agent" as const, kind: "tool call", text: "Bash ls" },
  ];
  const before = run([
    { type: "send", turn: "w", text: "waiting" },
    { type: "send", turn: "gone", text: "lost" },
  ]);
  const t = reduce(before, { type: "read", messages, open: ["x", "w"] });
  expect(t.turns.map((x) => x.name)).toEqual(["log-0", "w"]);
  expect(t.turns[0]?.parts.map((p) => p.kind)).toEqual(["text", "tool call"]);
  expect(t.running).toBe(true);
  expect(reduce(t, { type: "read", messages, open: [] }).running).toBe(false);
});

test("a read keeps a waiting turn whose send has not answered yet", () => {
  const before = run([{ type: "send", turn: "w", text: "in flight" }]);
  const t = reduce(before, { type: "read", messages: [], open: [], sending: ["w"] });
  expect(t.turns.map((x) => x.name)).toEqual(["w"]);
  expect(reduce(before, { type: "read", messages: [], open: [] }).turns).toEqual([]);
});

test("a log opens a turn for each spoken line of the person, and a lone agent line opens one", () => {
  const turns = turnsOfLog([
    { n: 0, speaker: "agent", kind: "spoken", text: "on its own" },
    { n: 1, speaker: "person", kind: "tooling", text: "[the map]" },
    { n: 2, speaker: "person", kind: "spoken", text: "q" },
    { n: 3, speaker: "agent", kind: "tool result", text: "ok" },
    { n: 4, speaker: "agent", kind: "odd", text: "skipped" },
  ]);
  expect(turns.map((x) => [x.text, x.parts.length])).toEqual([
    [undefined, 1],
    ["q", 1],
  ]);
});

test("tool parts collapse into one group that names the latest call, and thinking is hidden", () => {
  const p = (kind: Part["kind"], text: string): Part => ({
    id: text,
    kind,
    text,
    streaming: false,
  });
  expect(
    groupParts([
      p("thinking", "t"),
      p("tool result", "orphan"),
      p("tool call", "Read a"),
      p("tool result", "r"),
      p("tool call", "Bash b"),
      p("text", "done"),
      p("tool call", "Grep c"),
    ]),
  ).toEqual([
    {
      kind: "tools",
      calls: 2,
      latest: "Bash b",
      parts: [
        p("tool result", "orphan"),
        p("tool call", "Read a"),
        p("tool result", "r"),
        p("tool call", "Bash b"),
      ],
    },
    { kind: "text", part: p("text", "done") },
    { kind: "tools", calls: 1, latest: "Grep c", parts: [p("tool call", "Grep c")] },
  ]);
});

test("a task list event sets the background count, a read brings it back, a clear zeroes it", () => {
  let t = run([ev("chat-tasks", { count: 2 })]);
  expect(t.tasks).toBe(2);
  expect(run([ev("chat-tasks", { count: "x" })], t).tasks).toBe(2);
  t = run([{ type: "read", messages: [], open: [], tasks: 3 }], t);
  expect(t.tasks).toBe(3);
  expect(run([{ type: "read", messages: [], open: [] }], t).tasks).toBe(0);
  expect(run([ev("chat-tasks", { count: 0 })], t).tasks).toBe(0);
  expect(run([ev("chat-cleared", {})], t).tasks).toBe(0);
});

test("the header labels, the clock, the scroll rule and the end line", () => {
  expect(stateLabel("tool")).toBe("running a tool");
  expect(stateLabel("writing")).toBe("writing");
  expect(secondsNow({ state: "writing", seconds: 2, tokens: 0, at: 1000 }, 4500)).toBe(5);
  expect(secondsNow({ state: "writing", seconds: 2, tokens: 0, at: 1000 }, 0)).toBe(2);
  expect(nearBottom(900, 100, 1000)).toBe(true);
  expect(nearBottom(0, 100, 1000)).toBe(false);
  expect(endLine({ durationMs: 12400, costUsd: 0.041 })).toBe("12s · $0.04");
  expect(endLine({ durationMs: 0, costUsd: 0, error: "x" })).toBe("0s · $0.00 · x");
});

test("a dead event sets the dead error, an alive event clears it, and a read brings it back", () => {
  let t = run([ev("chat-dead", { error: "whole\nerror" })]);
  expect(t.dead).toBe("whole\nerror");
  t = run([ev("chat-alive", {})], t);
  expect(t.dead).toBeUndefined();
  t = reduce(EMPTY, { type: "read", messages: [], open: [], dead: "again" });
  expect(t.dead).toBe("again");
});

test("an exit end keeps its line, and its error stays out of the end line", () => {
  const t = run([
    ev("chat-turn-end", { turn: "a", durationMs: 0, costUsd: 0, error: "boom", exit: "gone" }),
  ]);
  expect(t.turns[0]?.end?.exit).toBe("gone");
  expect(endLine(t.turns[0]?.end as NonNullable<Turn["end"]>)).toBe("0s · $0.00");
});

describe("splitImages", () => {
  const open = "Open each image file above with your read tool before you answer.";
  test("takes the mapping lines and the request off the words, and names the files", () => {
    const text = `see both\n\n[Image #1] is the file /p/.werk/attachments/a.png\n[Image #3] is the file /p/.werk/attachments/b.jpg\n${open}`;
    expect(splitImages(text)).toEqual({
      text: "see both",
      images: [
        { n: 1, name: "a.png" },
        { n: 3, name: "b.jpg" },
      ],
    });
  });
  test("leaves a message without the request as it is", () => {
    expect(splitImages("plain\n[Image #1] is the file /x/a.png")).toEqual({
      text: "plain\n[Image #1] is the file /x/a.png",
      images: [],
    });
  });
  test("leaves a request with no mapping line as it is", () => {
    expect(splitImages(`words\n${open}`).images).toEqual([]);
  });
  test("a stored log turn carries its images", () => {
    const text = `x\n\n[Image #1] is the file /p/a.png\n${open}`;
    const turns = turnsOfLog([{ n: 0, speaker: "person", kind: "spoken", text }]);
    expect(turns[0]).toMatchObject({ text: "x", images: [{ n: 1, name: "a.png" }] });
  });
});

describe("questions", () => {
  const ask = { id: "q1", tool: "Bash", call: "{}", reason: "", rule: undefined, form: undefined };

  test("a question joins the thread once, and the event that closes it removes it", () => {
    let thread = reduce(EMPTY, { type: "event", kind: "chat-ask", data: { ask }, at: 0 });
    thread = reduce(thread, { type: "event", kind: "chat-ask", data: { ask }, at: 0 });
    thread = reduce(thread, {
      type: "event",
      kind: "chat-ask",
      data: { ask: { ...ask, id: "q2" } },
      at: 0,
    });
    expect(thread.asks.map((a) => a.id)).toEqual(["q1", "q2"]);
    thread = reduce(thread, { type: "event", kind: "chat-ask-closed", data: { id: "q1" }, at: 0 });
    expect(thread.asks.map((a) => a.id)).toEqual(["q2"]);
    thread = reduce(thread, { type: "event", kind: "chat-ask", data: {}, at: 0 });
    expect(thread.asks).toHaveLength(1);
  });

  test("a read brings the open questions, and a clear drops them", () => {
    const read = reduce(EMPTY, { type: "read", messages: [], open: ["t"], asks: [ask] });
    expect(read.asks).toEqual([ask]);
    expect(reduce(read, { type: "read", messages: [], open: [] }).asks).toEqual([]);
    expect(reduce(read, { type: "event", kind: "chat-cleared", data: {}, at: 0 }).asks).toEqual([]);
  });
});
