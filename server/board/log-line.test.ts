import { expect, test } from "bun:test";
import { summariseLine, summariseLog } from "./log-line";

const stored = (event: unknown, at = "2026-11-09T10:00:00.000Z") =>
  JSON.stringify({ at, line: typeof event === "string" ? event : JSON.stringify(event) });

test("a tool call shows the tool and its main input, and keeps the full time", () => {
  const line = summariseLine(
    stored({
      type: "assistant",
      message: {
        content: [{ type: "tool_use", name: "Bash", input: { command: "make test\nmore" } }],
      },
    }),
  );
  expect(line).toEqual({ at: "2026-11-09T10:00:00.000Z", text: "Bash make test", overseer: false });
});

test("a tool call with no known input shows only the tool", () => {
  const line = summariseLine(
    stored({
      type: "assistant",
      message: { content: [{ type: "tool_use", name: "Odd", input: { x: 1 } }] },
    }),
  );
  expect(line?.text).toBe("Odd");
});

test("model text, a tool result and a result line are one short line each", () => {
  const say = summariseLine(
    stored({ type: "assistant", message: { content: [{ type: "text", text: "Plan\nsecond" }] } }),
  );
  expect(say?.text).toBe("Plan");
  const result = summariseLine(
    stored({
      type: "user",
      message: {
        content: [{ type: "tool_result", content: [{ type: "text", text: "ok 12 tests" }] }],
      },
    }),
  );
  expect(result?.text).toBe("result: ok 12 tests");
  const empty = summariseLine(
    stored({ type: "user", message: { content: [{ type: "tool_result", content: "" }] } }),
  );
  expect(empty?.text).toBe("tool result");
  expect(summariseLine(stored({ type: "result", is_error: true }))?.text).toBe("result: error");
  expect(summariseLine(stored({ type: "result" }))?.text).toBe("result: done");
  expect(summariseLine(stored({ type: "system", subtype: "init" }))?.text).toBe("system init");
});

test("an overseer line is marked and names its act and reason", () => {
  const line = summariseLine(stored({ type: "werk_overseer", act: "cancel", reason: "silence" }));
  expect(line).toMatchObject({ text: "overseer cancel: silence", overseer: true });
  expect(summariseLine(stored({ type: "werk_overseer", act: "samples" }))?.text).toBe(
    "overseer samples",
  );
});

test("a stderr line, an unknown type and plain text still give a line", () => {
  expect(summariseLine(stored({ type: "werk_stderr", text: "boom" }))?.text).toBe("stderr: boom");
  expect(summariseLine(stored({ type: "mystery" }))?.text).toBe("mystery");
  expect(summariseLine(stored("not json at all"))?.text).toBe("not json at all");
});

test("a long summary is cut", () => {
  const text = "x".repeat(400);
  const line = summariseLine(
    stored({ type: "assistant", message: { content: [{ type: "text", text }] } }),
  );
  expect(line?.text.length).toBe(161);
  expect(line?.text.endsWith("…")).toBe(true);
});

test("a stored line that is not a record is left out of the log", () => {
  const text = [stored({ type: "result" }), "garbage", JSON.stringify({ at: 1 }), ""].join("\n");
  expect(summariseLog(text)).toHaveLength(1);
});
