import { describe, expect, test } from "bun:test";
import {
  agentArgs,
  agentEnv,
  getsInstructions,
  getsProject,
  isJudge,
  JUDGE_TOOLS,
  PROJECT_ENV,
  ROLES,
  WRITER_READ_TOOLS,
  writeRules,
} from "./run-policy";

const process_ = { PATH: "/bin", WERK_LOG: "/p/log", WERK_BOARD: "/p/board", OTHER: "x" };

describe("agentEnv", () => {
  test("a builder keeps every project setting, gets a scratch map and the session tag", () => {
    const env = agentEnv("builder", process_, { session: "s1", scratchMap: "/tmp/scratch/.werk" });
    expect(env.WERK_LOG).toBe("/p/log");
    expect(env.WERK_BOARD).toBe("/p/board");
    expect(env.WERK_SCRATCH_MAP).toBe("/tmp/scratch/.werk");
    expect(env.WERK_SESSION).toBe("s1");
    expect(env.OTHER).toBe("x");
  });

  test("a builder takes the settings it is given before those of the starting process", () => {
    const env = agentEnv("builder", process_, { session: "s", project: { WERK_LOG: "/q/log" } });
    expect(env.WERK_LOG).toBe("/q/log");
    expect(env.WERK_BOARD).toBeUndefined();
  });

  test("no other role gets a project setting, even from the starting process", () => {
    for (const role of ROLES.filter((r) => getsProject(r) === false)) {
      const env = agentEnv(role, process_, { session: "s", scratchMap: "/x" });
      for (const name of PROJECT_ENV) expect(env[name]).toBeUndefined();
      expect(env.WERK_SCRATCH_MAP).toBeUndefined();
      expect(env.PATH).toBe("/bin");
    }
  });

  test("an undefined value is dropped", () => {
    expect(agentEnv("binder", { A: undefined }, { session: "s" }).A).toBeUndefined();
  });
});

describe("roles", () => {
  test("only an agent that writes to the map gets the instructions", () => {
    expect(ROLES.filter(getsInstructions)).toEqual(["builder", "run-review"]);
  });

  test("the grader, the reviewer and the arbiter read only, like judges", () => {
    expect(ROLES.filter(isJudge)).toEqual(["grader", "reviewer", "arbiter"]);
  });
});

describe("agentArgs", () => {
  test("a judge has the fixed read list and a mode that refuses the rest without an ask", () => {
    const args = agentArgs("grader");
    expect(args[args.indexOf("--allowedTools") + 1]).toBe(JUDGE_TOOLS.join(","));
    expect(args[args.indexOf("--permission-mode") + 1]).toBe("dontAsk");
    expect(args[args.indexOf("--tools") + 1]).toBe("Read,Grep,Glob,Bash");
    expect(JUDGE_TOOLS.join(",")).not.toMatch(/Edit|Write/);
  });

  test("a step author has no tool at all", () => {
    const args = agentArgs("step-author");
    expect(args[args.indexOf("--tools") + 1]).toBe("");
  });

  test("a builder runs in the auto mode with edit tools, make and git", () => {
    const args = agentArgs("builder", ["--extra"], "m1");
    expect(args[args.indexOf("--permission-mode") + 1]).toBe("auto");
    expect(args[args.indexOf("--allowedTools") + 1]).toContain("Bash(make:*)");
    expect(args[args.indexOf("--allowedTools") + 1]).toContain("Bash(git:*)");
    expect(args[args.indexOf("--model") + 1]).toBe("m1");
    expect(args.at(-1)).toBe("--extra");
  });
});

describe("the plan writers", () => {
  const writers = ["spec-writer", "ticket-writer"] as const;

  test("each writer gets no project setting and no agent instructions", () => {
    for (const role of writers) {
      expect(getsProject(role)).toBe(false);
      expect(getsInstructions(role)).toBe(false);
      const env = agentEnv(role, process_, { session: "s" });
      for (const name of PROJECT_ENV) expect(env[name]).toBeUndefined();
    }
  });

  test("each writer reads, searches and runs read-only git, and writes only the named files", () => {
    for (const role of writers) {
      const args = agentArgs(role, [], undefined, ["/work/spec.md", "notes/a.md"]);
      const allowed = (args[args.indexOf("--allowedTools") + 1] ?? "").split(",");
      expect(allowed).toEqual([
        ...WRITER_READ_TOOLS,
        "Write(//work/spec.md)",
        "Edit(//work/spec.md)",
        "Write(notes/a.md)",
        "Edit(notes/a.md)",
      ]);
      expect(allowed).not.toContain("Bash");
      expect(allowed).not.toContain("Write");
      expect(WRITER_READ_TOOLS.join(",")).not.toMatch(/push|commit|checkout|reset/);
      expect(args[args.indexOf("--permission-mode") + 1]).toBe("dontAsk");
    }
  });

  test("a writer with no named file may write nothing", () => {
    const args = agentArgs("spec-writer");
    expect(args[args.indexOf("--allowedTools") + 1]).toBe(WRITER_READ_TOOLS.join(","));
  });

  test("a write rule for an absolute path starts with two slashes", () => {
    expect(writeRules("/a/b")).toEqual(["Write(//a/b)", "Edit(//a/b)"]);
  });
});
