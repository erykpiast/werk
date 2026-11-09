import { describe, expect, test } from "bun:test";
import { type ArgSpec, normalizeId, parseArgs, usageLine } from "./args";

const spec: ArgSpec = {
  verb: "demo",
  positionals: [{ name: "id", kind: "id" }],
  flags: [
    { name: "parent", kind: "id" },
    { name: "title", kind: "text", required: true },
    { name: "force" },
  ],
};

const ok = (argv: string[], s: ArgSpec = spec) => {
  const parsed = parseArgs(s, argv);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.call;
};
const error = (argv: string[], s: ArgSpec = spec) => {
  const parsed = parseArgs(s, argv);
  if (parsed.ok) throw new Error("expected an error");
  return parsed.error;
};

describe("ids", () => {
  test("one leading hash sign is dropped", () => {
    expect(normalizeId("#abc")).toBe("abc");
    expect(normalizeId("abc")).toBe("abc");
    expect(normalizeId("##abc")).toBe("#abc");
  });

  test("#abc and abc reach the verb as the same id, positional and flag", () => {
    const a = ok(["#abc", "--title", "t", "--parent", "#p"]);
    const b = ok(["abc", "--title", "t", "--parent", "p"]);
    expect(a).toEqual(b);
    expect(a.positionals.id).toBe("abc");
    expect(a.flags.parent).toBe("p");
  });

  test("a text argument keeps its hash sign", () => {
    expect(ok(["a", "--title", "#abc"]).flags.title).toBe("#abc");
    expect(ok(["a", "--title=#abc"]).flags.title).toBe("#abc");
  });

  test("a text value may start with two dashes", () => {
    expect(ok(["a", "--title", "--x"]).flags.title).toBe("--x");
  });
});

describe("calls that cannot be read", () => {
  test("unknown flag", () => expect(error(["a", "--title", "t", "--nope"])).toContain("--nope"));
  test("missing required flag", () => expect(error(["a"])).toContain("--title"));
  test("missing id", () => expect(error(["--title", "t"])).toContain("<id>"));
  test("empty id", () => expect(error(["", "--title", "t"])).toContain("<id>"));
  test("flag without its value", () => expect(error(["a", "--title"])).toContain("needs a value"));
  test("value on a flag that takes none", () =>
    expect(error(["a", "--title", "t", "--force=1"])).toContain("takes no value"));
  test("extra argument", () => expect(error(["a", "b", "--title", "t"])).toContain("b"));
  test("unknown actor", () => expect(error(["a", "--title", "t", "--actor", "x"])).toContain("x"));
  test("a named agent is an agent", () => {
    expect(ok(["a", "--title", "t", "--actor", "agent-1"]).actor).toBe("agent-1");
  });
});

describe("actor", () => {
  test("defaults to the agent", () => expect(ok(["a", "--title", "t"]).actor).toBe("agent"));
  test("the person is named by the flag", () => {
    expect(ok(["a", "--title", "t", "--actor", "you"]).actor).toBe("you");
    expect(ok(["a", "--title", "t", "--actor=agent"]).actor).toBe("agent");
  });
  test("a flag with no value reads as true", () =>
    expect(ok(["a", "--title", "t", "--force"]).flags.force).toBe("true"));
});

describe("subverbs and optional positionals", () => {
  const sub: ArgSpec = {
    verb: "ticket",
    subverbs: ["list", "show"],
    positionals: [{ name: "id", kind: "id", optional: true }],
  };

  test("a known subverb is read first", () => {
    const call = ok(["show", "#t1"], sub);
    expect(call.subverb).toBe("show");
    expect(call.positionals.id).toBe("t1");
  });
  test("the optional id may be left out", () => expect(ok(["list"], sub).positionals).toEqual({}));
  test("unknown subverb", () => expect(error(["zap"], sub)).toContain("zap"));
  test("missing subverb", () => expect(error([], sub)).toContain("subverb"));
  test("a text positional is a plain argument", () => {
    const s: ArgSpec = { verb: "say", positionals: [{ name: "note", kind: "text" }] };
    expect(ok(["#hi"], s).positionals.note).toBe("#hi");
    expect(error([], s)).toContain("<note>");
  });
});

describe("usage line", () => {
  test("starts with werk and shows every part", () => {
    expect(usageLine(spec)).toBe(
      "werk demo <id> [--parent <id>] --title <text> [--force] [--actor <agent|you>]",
    );
  });
  test("shows subverbs and optional positionals", () => {
    const line = usageLine({
      verb: "ticket",
      subverbs: ["list", "show"],
      positionals: [{ name: "id", kind: "id", optional: true }],
    });
    expect(line).toStartWith("werk ticket <list|show> [<id>]");
  });
});

describe("short flags", () => {
  const withShort: ArgSpec = { verb: "demo", flags: [{ name: "n", short: "n", kind: "text" }] };
  test("one dash and a letter reads as the flag", () => {
    expect(ok(["-n", "3"], withShort).flags.n).toBe("3");
  });
});

describe("a repeatable flag", () => {
  test("keeps every value, joined with a newline", () => {
    const spec = { verb: "v", flags: [{ name: "g", kind: "text" as const, repeatable: true }] };
    const parsed = parseArgs(spec, ["--g", "a", "--g", "b"]);
    expect(parsed.ok && parsed.call.flags.g).toBe("a\nb");
  });
});
