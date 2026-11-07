import { describe, expect, test } from "bun:test";
import { isNoSuchSession, makeStreamReader, type Part } from "./stream";

const line = (value: unknown) => JSON.stringify(value);

function read(...events: unknown[]): Part[] {
  const reader = makeStreamReader();
  return events.flatMap((event) => reader(line(event)));
}

describe("makeStreamReader", () => {
  test("names the session once, from the first event that carries it", () => {
    const parts = read(
      { type: "system", subtype: "init", session_id: "s1" },
      { type: "system", session_id: "s1" },
      { type: "system", session_id: "s2" },
    );
    expect(parts).toEqual([
      { kind: "session", id: "s1" },
      { kind: "session", id: "s2" },
    ]);
  });

  test("reads the command names of a start event without the leading slash", () => {
    const init = (slash_commands: unknown) => ({ type: "system", subtype: "init", slash_commands });
    expect(read(init(["/review", "compact", "", 7]))).toEqual([
      { kind: "commands", names: ["review", "compact"] },
    ]);
    expect(read(init([]))).toEqual([{ kind: "commands", names: [] }]);
    expect(read({ type: "system", subtype: "status", slash_commands: ["x"] })).toEqual([]);
  });

  test("reads the length of a full background task list, and nothing else sets a count", () => {
    const list = (tasks: unknown) => ({
      type: "system",
      subtype: "background_tasks_changed",
      tasks,
    });
    expect(read(list([{ task_id: "a" }, { task_id: "b" }]), list([]))).toEqual([
      { kind: "tasks", count: 2 },
      { kind: "tasks", count: 0 },
    ]);
    expect(read(list("x"), { type: "system", subtype: "task_started" })).toEqual([]);
  });

  test("streams states, tokens and usage, and gives a streamed block its finished id", () => {
    const stream = (event: unknown) => ({ type: "stream_event", event });
    const parts = read(
      stream({ type: "message_start", message: { id: "m1", usage: { output_tokens: 3 } } }),
      stream({ type: "content_block_start", index: 0, content_block: { type: "thinking" } }),
      stream({ type: "content_block_start", index: 1, content_block: { type: "text" } }),
      stream({ type: "content_block_start", index: 2, content_block: { type: "tool_use" } }),
      stream({ type: "content_block_start", index: 3, content_block: { type: "image" } }),
      stream({ type: "content_block_delta", index: 1, delta: { type: "text_delta", text: "Hi" } }),
      stream({ type: "content_block_delta", index: 0, delta: { thinking: "hm" } }),
      stream({ type: "content_block_delta", index: 1, delta: { type: "other" } }),
      stream({ type: "message_delta", usage: { output_tokens: 9 } }),
      stream({ type: "message_stop" }),
    );
    expect(parts).toEqual([
      { kind: "tokens", output: 3, start: true },
      { kind: "state", state: "thinking" },
      { kind: "state", state: "writing" },
      { kind: "state", state: "tool" },
      { kind: "token", id: "m1:1", text: "Hi" },
      { kind: "token", id: "m1:0", text: "hm" },
      { kind: "tokens", output: 9, start: false },
    ]);
  });

  test("finished blocks of one message get numbered ids that match the streamed ones", () => {
    const parts = read(
      { type: "assistant", message: { id: "m1", content: [{ type: "thinking", thinking: "t" }] } },
      {
        type: "assistant",
        message: {
          id: "m1",
          content: [
            { type: "text", text: "Hello" },
            { type: "tool_use", id: "tu1", name: "Bash", input: { command: "ls" } },
            { type: "unknown" },
          ],
        },
      },
    );
    expect(parts).toEqual([
      { kind: "block", id: "m1:0", block: "thinking", text: "t" },
      { kind: "block", id: "m1:1", block: "text", text: "Hello" },
      {
        kind: "block",
        id: "tu1",
        block: "tool call",
        tool: "Bash",
        text: 'Bash {"command":"ls"}',
      },
    ]);
  });

  test("a tool result keeps its text, from a string or from text parts", () => {
    const result = (content: unknown) => ({
      type: "user",
      message: {
        content: [{ type: "tool_result", tool_use_id: "tu1", content }, { type: "text" }],
      },
    });
    const parts = read(result("done"), result([{ text: "a" }, { text: "b" }, {}]), result(5));
    expect(parts.map((p) => (p.kind === "block" ? p.text : undefined))).toEqual(["done", "ab", ""]);
    expect(parts[0]).toMatchObject({ id: "tu1:result", block: "tool result" });
    expect(read({ type: "user", message: { content: "plain" } })).toEqual([]);
  });

  test("a call of the conversation reports its four token counts, and a subagent's call does not", () => {
    const usage = {
      input_tokens: 10,
      output_tokens: 20,
      cache_read_input_tokens: 30_000,
      cache_creation_input_tokens: 40,
    };
    const own = read({ type: "assistant", message: { id: "m1", content: [], usage } });
    expect(own).toEqual([{ kind: "usage", used: 30_070 }]);
    expect(
      read({
        type: "assistant",
        parent_tool_use_id: "tu9",
        message: { id: "m2", content: [], usage },
      }),
    ).toEqual([]);
    expect(read({ type: "assistant", message: { id: "m3", content: [], usage: {} } })).toEqual([]);
  });

  test("a result lists the window of each model", () => {
    const parts = read({
      type: "result",
      is_error: false,
      modelUsage: {
        "claude-sonnet-5-5[1m]": { contextWindow: 200_000 },
        "claude-opus-5-5": { contextWindow: 1_000_000 },
        bad: { contextWindow: "x" },
      },
    });
    expect(parts[0]).toMatchObject({
      windows: { "claude-sonnet-5-5[1m]": 200_000, "claude-opus-5-5": 1_000_000 },
    });
  });

  test("a result ends the turn with its duration and cost, and an error carries its text", () => {
    expect(
      read({ type: "result", is_error: false, duration_ms: 1200, total_cost_usd: 0.04 }),
    ).toEqual([{ kind: "end", durationMs: 1200, costUsd: 0.04, windows: {} }]);
    const failed = read({ type: "result", is_error: true, errors: ["a", "b"] });
    expect(failed).toEqual([
      { kind: "end", error: "a\nb", durationMs: 0, costUsd: 0, windows: {} },
    ]);
    expect(read({ type: "result", is_error: true, result: "boom" })[0]).toMatchObject({
      error: "boom",
    });
    expect(read({ type: "result", is_error: true, subtype: "bad" })[0]).toMatchObject({
      error: "bad",
    });
    expect(read({ type: "result", is_error: true })[0]).toMatchObject({
      error: "the agent reported an error",
    });
  });

  test("a line that is not a JSON object gives no part", () => {
    const reader = makeStreamReader();
    for (const text of ["not json", "[1]", "null", "5", line({ type: "rate_limit_event" })]) {
      expect(reader(text)).toEqual([]);
    }
  });
});

describe("isNoSuchSession", () => {
  test("is true only for the Claude Code text about a missing session", () => {
    expect(isNoSuchSession("Error: No conversation found with session ID: abc")).toBe(true);
    expect(isNoSuchSession("login required")).toBe(false);
  });
});

describe("control requests", () => {
  test("a permission request is an ask part, and a cancel names its id", () => {
    const read = makeStreamReader();
    const parts = read(
      JSON.stringify({
        type: "control_request",
        request_id: "r1",
        request: { subtype: "can_use_tool", tool_name: "Bash", input: { command: "ls" } },
      }),
    );
    expect(parts).toMatchObject([{ kind: "ask", ask: { id: "r1", tool: "Bash" } }]);
    expect(read(JSON.stringify({ type: "control_cancel_request", request_id: "r1" }))).toEqual([
      { kind: "ask-cancel", id: "r1" },
    ]);
  });
});
