import { describe, expect, test } from "bun:test";
import { allowedTools, chatArgs, DEFAULT_ALLOW, DEFAULT_SETTINGS } from "./launch-args";

describe("allowedTools", () => {
  test("without the flag the whole default list is allowed", () => {
    expect(allowedTools(undefined)).toEqual(DEFAULT_ALLOW);
  });

  test("the flag narrows the list by tool name or by entry, and never widens it", () => {
    expect(allowedTools("Read, Edit")).toEqual(["Read", "Edit"]);
    expect(allowedTools("Bash")).toEqual(DEFAULT_ALLOW.filter((entry) => entry.startsWith("Bash")));
    expect(allowedTools("Bash(werk:*)")).toEqual(["Bash(werk:*)"]);
    expect(allowedTools("WebFetch,Read")).toEqual(["Read"]);
    expect(allowedTools("")).toEqual([]);
  });
});

describe("chatArgs", () => {
  const base = { session: undefined, settings: DEFAULT_SETTINGS, allow: undefined };
  const after = (args: string[], flag: string) => args[args.indexOf(flag) + 1];

  test("streams JSON both ways, with partial messages and the auto permission mode", () => {
    const args = chatArgs(base);
    expect(after(args, "--input-format")).toBe("stream-json");
    expect(after(args, "--output-format")).toBe("stream-json");
    expect(args).toContain("--include-partial-messages");
    expect(after(args, "--permission-mode")).toBe("auto");
  });

  test("pins the model and the effort, and gives the advisor in the settings", () => {
    const args = chatArgs(base);
    expect(after(args, "--model")).toBe("claude-sonnet-5-5[1m]");
    expect(after(args, "--effort")).toBe("high");
    expect(JSON.parse(after(args, "--settings") as string)).toEqual({
      advisorModel: "claude-opus-5-5",
    });
  });

  test("the allow flag narrows the allowed tools", () => {
    expect(after(chatArgs({ ...base, allow: "Read" }), "--allowedTools")).toBe("Read");
  });

  test("a stored session is resumed, and none is not", () => {
    expect(after(chatArgs({ ...base, session: "s-1" }), "--resume")).toBe("s-1");
    expect(chatArgs(base)).not.toContain("--resume");
  });
});
