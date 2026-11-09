import { describe, expect, test } from "bun:test";
import {
  askTimeoutMs,
  classifierPrompt,
  DEFAULT_ASK_TIMEOUT_MS,
  DEFAULT_BINDER_SILENCE_MS,
  DEFAULT_SILENCE_MS,
  lineFacts,
  parseVerdict,
  silenceLimitMs,
} from "./overseer-policy";

describe("silenceLimitMs", () => {
  test("is 60 seconds by default and 3 minutes for the binder", () => {
    expect(silenceLimitMs("builder", {})).toBe(DEFAULT_SILENCE_MS);
    expect(silenceLimitMs("binder", {})).toBe(DEFAULT_BINDER_SILENCE_MS);
    expect(DEFAULT_SILENCE_MS).toBe(60_000);
    expect(DEFAULT_BINDER_SILENCE_MS).toBe(180_000);
  });
  test("comes from the settings, and a bad value falls back", () => {
    expect(silenceLimitMs("grader", { WERK_SILENCE_MS: "250" })).toBe(250);
    expect(silenceLimitMs("binder", { WERK_SILENCE_BINDER_MS: "900" })).toBe(900);
    expect(silenceLimitMs("grader", { WERK_SILENCE_MS: "abc" })).toBe(DEFAULT_SILENCE_MS);
    expect(silenceLimitMs("grader", { WERK_SILENCE_MS: "0" })).toBe(DEFAULT_SILENCE_MS);
    expect(askTimeoutMs({})).toBe(DEFAULT_ASK_TIMEOUT_MS);
    expect(askTimeoutMs({ WERK_ASK_TIMEOUT_MS: "5" })).toBe(5);
  });
});

describe("lineFacts", () => {
  test("a stream event is partial text", () => {
    expect(lineFacts('{"type":"stream_event","event":{}}').partial).toBe(true);
    expect(lineFacts('{"type":"assistant"}').partial).toBe(false);
  });
  test("reads the tool calls that start and end", () => {
    const use = JSON.stringify({ message: { content: [{ type: "tool_use", id: "t1" }] } });
    const done = JSON.stringify({
      message: { content: [{ type: "tool_result", tool_use_id: "t1" }] },
    });
    expect(lineFacts(use).opened).toEqual(["t1"]);
    expect(lineFacts(done).closed).toEqual(["t1"]);
  });
  test("a line that is not JSON has no facts", () => {
    expect(lineFacts("nope")).toEqual({ partial: false, opened: [], closed: [] });
  });
});

describe("parseVerdict", () => {
  test("reads an allow and a deny with their comments", () => {
    expect(parseVerdict('ok {"verdict":"allow","comment":"fits"}')).toEqual({
      verdict: "allow",
      comment: "fits",
    });
    expect(parseVerdict('{"verdict":"deny","comment":"no"}').verdict).toBe("deny");
  });
  test("no verdict, an unreadable answer or an unknown verdict means deny", () => {
    expect(parseVerdict(undefined).verdict).toBe("deny");
    expect(parseVerdict("allow it").verdict).toBe("deny");
    expect(parseVerdict("{bad json}").verdict).toBe("deny");
    expect(parseVerdict('{"verdict":"maybe"}').verdict).toBe("deny");
  });
});

test("classifierPrompt holds the tool, the input and the ticket", () => {
  const prompt = classifierPrompt({ tool: "Bash", input: { command: "ls" } }, "build x");
  expect(prompt).toContain("Tool: Bash");
  expect(prompt).toContain('"command":"ls"');
  expect(prompt).toContain("build x");
});
