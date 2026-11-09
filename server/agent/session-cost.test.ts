import { expect, test } from "bun:test";
import { costOfLine } from "./session-cost";

test("reads dollars and tokens from a result event", () => {
  const line = JSON.stringify({
    type: "result",
    total_cost_usd: 0.25,
    usage: {
      input_tokens: 1,
      output_tokens: 2,
      cache_read_input_tokens: 3,
      cache_creation_input_tokens: 4,
    },
  });
  expect(costOfLine(line)).toEqual({
    usd: 0.25,
    tokens: { input: 1, output: 2, cacheRead: 3, cacheWrite: 4 },
  });
});

test("a result with no numbers costs zero", () => {
  expect(costOfLine('{"type":"result"}')?.usd).toBe(0);
});

test("another event, a bad line or a non-object has no cost", () => {
  expect(costOfLine('{"type":"assistant"}')).toBeUndefined();
  expect(costOfLine("nope")).toBeUndefined();
  expect(costOfLine("null")).toBeUndefined();
});
