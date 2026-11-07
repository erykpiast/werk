import { describe, expect, test } from "bun:test";
import {
  chmodSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import type { FoldedMap } from "./build-rule-titles";
import {
  buildLaunchConfig,
  INSTRUCTIONS_PATH,
  LAUNCHER_DIR,
  parseSubagent,
  ROLE_ENV,
  SOURCE_DIR,
  SUBAGENT_PATHS,
} from "./launch-config";

const instructions = readFileSync(join(SOURCE_DIR, INSTRUCTIONS_PATH), "utf8");
const subagent = readFileSync(join(SOURCE_DIR, SUBAGENT_PATHS["test-scope"] as string), "utf8");

/** The verbs that v0 builds; the pipeline verbs are not among them. */
const V0_VERBS = new Set([
  "add",
  "link",
  "unlink",
  "move",
  "retitle",
  "edit",
  "status",
  "kill",
  "reopen",
  "rederive",
  "stale",
  "propose",
  "accept",
  "discard",
  "remove",
  "restore",
  "removed",
  "show",
  "search",
  "find",
  "say",
  "inbox",
  "convos",
  "recall",
  "quote",
  "serve",
  "help",
]);

const verbsIn = (text: string) =>
  [...text.matchAll(/\bwerk ([a-z][a-z-]*)/g)].map((m) => m[1] as string);

const map: FoldedMap = {
  cards: [
    { id: "how", title: "Build rules", status: "decided" },
    { id: "b", title: "Tests run first", status: "decided", parent: "how" },
    { id: "d", title: "Open rule", status: "open", parent: "how" },
  ],
};

describe("shipped texts", () => {
  test("every werk verb in the texts is a verb v0 builds", () => {
    const found = new Set([...verbsIn(instructions), ...verbsIn(subagent)]);
    expect(found.size).toBeGreaterThan(5);
    for (const verb of found) expect(V0_VERBS.has(verb)).toBe(true);
  });

  test("the instruction text names no pipeline command", () => {
    for (const verb of verbsIn(instructions)) {
      expect(["prototype", "ticket", "followup", "plan", "build"]).not.toContain(verb);
    }
    expect(instructions).not.toMatch(/prototyp|follow-up|followup|ticket/i);
  });

  test("the instruction text cites no real card of werk's map", () => {
    const ids = [...instructions.matchAll(/#([a-z][a-z0-9]*(?:-[a-z0-9]+)+)/g)].map((m) => m[1]);
    for (const id of ids) expect(id).toMatch(/^checkout/);
  });
});

describe("buildLaunchConfig", () => {
  test("role chat appends the text and the decided how titles, not an open one", () => {
    const { args } = buildLaunchConfig({ role: "chat", map, baseEnv: {} });
    const at = args.indexOf("--append-system-prompt");
    const prompt = args[at + 1] as string;
    expect(prompt).toContain(instructions.trim());
    expect(prompt).toContain("#b — Tests run first");
    expect(prompt).not.toContain("Open rule");
  });

  test("with no decided how card the prompt holds no title list", () => {
    const { args } = buildLaunchConfig({
      role: "chat",
      map: { cards: [{ id: "how", title: "Build rules", status: "decided" }] },
      baseEnv: {},
    });
    expect(args[args.indexOf("--append-system-prompt") + 1]).not.toContain(
      "Build rules of this project",
    );
  });

  test("ships the test-scope subagent", () => {
    const { args } = buildLaunchConfig({ role: "chat", baseEnv: {} });
    const agents = JSON.parse(args[args.indexOf("--agents") + 1] as string);
    expect(Object.keys(agents)).toEqual(["test-scope"]);
    expect(agents["test-scope"].tools).toEqual(["Read", "Grep", "Glob", "Bash"]);
  });

  test("the environment holds the role, the launcher first on PATH, and no token", () => {
    const { env } = buildLaunchConfig({
      role: "chat",
      baseEnv: {
        PATH: ["/usr/bin", LAUNCHER_DIR].join(delimiter),
        WERK_TOKEN: "t",
        WERK_SERVER_TOKEN: "s",
        HOME: "/h",
      },
    });
    expect(env[ROLE_ENV]).toBe("chat");
    expect(env.PATH?.split(delimiter)).toEqual([LAUNCHER_DIR, "/usr/bin"]);
    expect(env.HOME).toBe("/h");
    expect(Object.keys(env).filter((name) => /TOKEN/.test(name))).toEqual([]);
  });

  test("a project that holds the same files gets no second copy", () => {
    const project = mkdtempSync(join(tmpdir(), "werk-launch-"));
    try {
      const copy = (from: string, to: string) => {
        mkdirSync(dirname(join(project, to)), { recursive: true });
        cpSync(join(SOURCE_DIR, from), join(project, to));
      };
      copy(INSTRUCTIONS_PATH, INSTRUCTIONS_PATH);
      const { args } = buildLaunchConfig({ role: "chat", projectDir: project, baseEnv: {} });
      expect(args).toEqual([]);
      const withTitles = buildLaunchConfig({ role: "chat", projectDir: project, map, baseEnv: {} });
      expect(withTitles.args[1]).not.toContain(instructions.trim());
      expect(withTitles.args[1]).toContain("#b — Tests run first");
      writeFileSync(join(project, INSTRUCTIONS_PATH), `${instructions}x`);
      const changed = buildLaunchConfig({ role: "chat", projectDir: project, baseEnv: {} });
      expect(changed.args[1]).toContain(instructions.trim());
      const agents = JSON.parse(changed.args[changed.args.indexOf("--agents") + 1] as string);
      expect(Object.keys(agents)).toEqual(["test-scope"]);
    } finally {
      rmSync(project, { recursive: true, force: true });
    }
  });
});

describe("the environment werk sets", () => {
  test("every setting werk adds starts with WERK_, and the others are the search list", () => {
    const base = { HOME: "/h", PATH: "/usr/bin" };
    for (const role of ["chat", "reviewer"]) {
      const { env } = buildLaunchConfig({ role, baseEnv: base });
      const added = Object.keys(env).filter((name) => !(name in base) || name === "PATH");
      expect(added.sort()).toEqual(["PATH", ROLE_ENV]);
      for (const name of Object.keys(env)) {
        if (name in base) continue;
        expect(name.startsWith("WERK_")).toBe(true);
      }
    }
  });
});

describe("parseSubagent", () => {
  test("refuses a file without front matter or a name", () => {
    expect(() => parseSubagent("no front matter")).toThrow();
    expect(() => parseSubagent("---\ndescription: x\n---\nbody")).toThrow();
  });
});

describe("the launcher", () => {
  test("runs the checkout's code from another folder, ahead of a later werk", () => {
    const work = mkdtempSync(join(tmpdir(), "werk-launcher-"));
    try {
      const decoy = join(work, "decoy");
      mkdirSync(decoy);
      writeFileSync(join(decoy, "werk"), "#!/bin/sh\necho DECOY\n");
      chmodSync(join(decoy, "werk"), 0o755);
      const project = join(work, "project", "inner");
      mkdirSync(project, { recursive: true });
      const bunDir = dirname(process.execPath);
      const run = Bun.spawnSync(["werk", "show", "what"], {
        cwd: project,
        env: { ...process.env, PATH: [LAUNCHER_DIR, decoy, bunDir].join(delimiter) },
      });
      const output = `${run.stdout}${run.stderr}`;
      expect(output).not.toContain("DECOY");
      expect(output).toContain("werk");
      expect(output).toMatch(/unknown verb show|no map/);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });
});
