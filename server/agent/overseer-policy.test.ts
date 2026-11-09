import { describe, expect, test } from "bun:test";
import {
  agentsAtOnce,
  askTimeoutMs,
  capMs,
  classifierPrompt,
  DEFAULT_ASK_TIMEOUT_MS,
  DEFAULT_BINDER_SILENCE_MS,
  DEFAULT_SILENCE_MS,
  descendants,
  lineFacts,
  loopIntervalMs,
  loopPrompt,
  MAX_CAP_MS,
  parseLoopVerdict,
  parseProcessTable,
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
    expect(lineFacts("nope")).toEqual({
      partial: false,
      opened: [],
      closed: [],
      calls: [],
    });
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

describe("the loop and cap settings", () => {
  test("the loop interval is 5 minutes, and a setting changes it", () => {
    expect(loopIntervalMs({})).toBe(300_000);
    expect(loopIntervalMs({ WERK_LOOP_MS: "40" })).toBe(40);
  });
  test("a cap is clamped to at most 900 seconds, and at most 5 agents run at once", () => {
    expect(capMs({})).toBe(MAX_CAP_MS);
    expect(capMs({ WERK_CAP_MS: "5000000" })).toBe(900_000);
    expect(capMs({ WERK_CAP_MS: "600000" })).toBe(600_000);
    expect(agentsAtOnce({})).toBe(5);
    expect(agentsAtOnce({ WERK_AGENTS: "50" })).toBe(5);
    expect(agentsAtOnce({ WERK_AGENTS: "2" })).toBe(2);
    expect(agentsAtOnce({ WERK_AGENTS: "0" })).toBe(5);
  });
});

describe("parseLoopVerdict", () => {
  test("reads looping and not looping with the reason", () => {
    expect(parseLoopVerdict('{"verdict":"looping","reason":"same edit"}')).toEqual({
      looping: true,
      reason: "same edit",
    });
    expect(parseLoopVerdict('ok {"verdict":"not_looping","reason":"moves"}')?.looping).toBe(false);
  });
  test("no answer, an unreadable one or an unknown verdict is no verdict", () => {
    expect(parseLoopVerdict(undefined)).toBeUndefined();
    expect(parseLoopVerdict("looping")).toBeUndefined();
    expect(parseLoopVerdict("{bad}")).toBeUndefined();
    expect(parseLoopVerdict('{"verdict":"maybe"}')).toBeUndefined();
  });
  test("the prompt holds the brief and the calls", () => {
    const prompt = loopPrompt([{ name: "Bash", input: { command: "ls" } }], "build x");
    expect(prompt).toContain("build x");
    expect(prompt).toContain('1. Bash {"command":"ls"}');
  });
});

describe("the process table", () => {
  const table = parseProcessTable(
    [
      "  10     1   0:01.50",
      "  11    10  1-02:03:04",
      "  12    11     00:10",
      " 99 1 nonsense",
    ].join("\n"),
  );
  test("reads the CPU time in every format and skips a row it cannot read", () => {
    expect(table.map((p) => p.cpuMs)).toEqual([1500, 93_784_000, 10_000]);
  });
  test("lists every process below a root at any depth", () => {
    expect(descendants(table, 10).map((p) => p.pid)).toEqual([11, 12]);
    expect(descendants(table, 12)).toEqual([]);
  });
});
