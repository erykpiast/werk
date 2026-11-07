import { expect, test } from "bun:test";
import { callLabel, toolSummary } from "./tool-summary";

const call = (tool: string, input: unknown) => `${tool} ${JSON.stringify(input)}`;

test("the worked example: one call, two calls, and a call with no main input", () => {
  expect(toolSummary(call("Read", { file_path: "src/a.ts" }), 1)).toBe("Read src/a.ts · 1 call");
  expect(toolSummary(call("Bash", { command: "werk show retry" }), 2)).toBe(
    "Bash werk show retry · 2 calls",
  );
  expect(toolSummary(call("Task", { prompt: "x" }), 3)).toBe("Task · 3 calls");
  expect(toolSummary("", 0)).toBe("0 calls");
});

test("the main input is the first non-empty of the listed keys", () => {
  expect(callLabel(call("Grep", { pattern: "a", path: "src" }))).toBe("Grep src");
  expect(callLabel(call("X", { command: "", path: "p" }))).toBe("X p");
  expect(callLabel(call("X", { command: "  \n ", pattern: "q" }))).toBe("X q");
  expect(callLabel(call("X", { address: "http://a" }))).toBe("X http://a");
  expect(callLabel(call("X", { query: "why" }))).toBe("X why");
  expect(callLabel(call("X", { description: "d" }))).toBe("X d");
  expect(callLabel(call("X", { command: 4 }))).toBe("X");
});

test("only the first line shows, cut to about 80 characters", () => {
  expect(callLabel(call("Bash", { command: "\nfirst\nsecond" }))).toBe("Bash first");
  const long = "y".repeat(100);
  expect(callLabel(call("Bash", { command: long }))).toBe(`Bash ${"y".repeat(80)}…`);
});

test("a call that is not JSON after the tool name shows the tool only", () => {
  expect(callLabel("Bash not json")).toBe("Bash");
  expect(callLabel("Bash")).toBe("Bash");
  expect(callLabel("Bash 5")).toBe("Bash");
});
