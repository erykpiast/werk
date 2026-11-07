import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { freshProject } from "../../test/project";
import { clearVerbs } from "./registry";
import { runCli } from "./run";

const registryPath = join(import.meta.dirname, "registry.ts");

/** A verb module in a temporary copy of the verbs folder; it imports only the registry. */
const verbModule = (name: string, extra: string, body: string) => `
import { Refused, register } from ${JSON.stringify(registryPath)};
register({ verb: ${JSON.stringify(name)}, summary: "test verb ${name}", ${extra}
  run: (call, io) => { ${body} } });
`;

const project = freshProject();

/** A folder for verb modules of the test; it holds no real verb, whose imports are relative. */
let dir: string;
beforeEach(() => {
  clearVerbs();
  dir = mkdtempSync(join(tmpdir(), "werk-verbs-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const add = (file: string, source: string) => writeFileSync(join(dir, file), source);

async function call(...argv: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await runCli(
    argv,
    { out: (t) => out.push(t), err: (t) => err.push(t) },
    {
      verbsDir: dir,
      cwd: project.dir,
    },
  );
  return { code, out: out.join("\n"), err: err.join("\n") };
}

describe("registration", () => {
  test("a verb added in its own module appears in the help", async () => {
    add("alpha.ts", verbModule("alpha", "flags: [{ name: 'x', kind: 'text' }],", ""));
    for (const argv of [[], ["help"]]) {
      const r = await call(...argv);
      expect(r.code).toBe(0);
      expect(r.out).toContain("werk alpha [--x <text>]");
      expect(r.out).toContain("test verb alpha");
    }
  });

  test("a second registration of a name replaces the first", async () => {
    add("a.ts", verbModule("same", "", "io.out('first');"));
    add("b.ts", verbModule("same", "", "io.out('second');"));
    expect((await call("same")).out).toBe("second");
  });

  test("with no verb the help says so when none is registered", async () => {
    expect((await call()).out).toBe("werk: no verbs registered");
  });

  test("a missing verbs folder loads nothing", async () => {
    rmSync(dir, { recursive: true });
    expect((await call()).code).toBe(0);
  });

  test("an unknown verb exits 2 with the help", async () => {
    add("alpha.ts", verbModule("alpha", "", ""));
    const r = await call("nope");
    expect(r.code).toBe(2);
    expect(r.err).toContain("unknown verb nope");
    expect(r.err).toContain("werk alpha");
  });
});

describe("exit codes", () => {
  test("a success exits 0", async () => {
    add("ok.ts", verbModule("ok", "", "io.out('done');"));
    expect(await call("ok")).toEqual({ code: 0, out: "done", err: "" });
  });

  test("a verb that returns a code exits with it", async () => {
    add("ret.ts", verbModule("ret", "", "return 0;"));
    expect((await call("ret")).code).toBe(0);
  });

  test("a refusal exits 1 and prints its rule", async () => {
    add("no.ts", verbModule("no", "", "throw new Refused('rule broken: no way');"));
    const r = await call("no");
    expect(r.code).toBe(1);
    expect(r.err).toBe("rule broken: no way");
  });

  test("a verb that crashes is not a refusal", async () => {
    add("boom.ts", verbModule("boom", "", "throw new Error('boom');"));
    await expect(call("boom")).rejects.toThrow("boom");
  });

  test("an unknown flag exits 2 with a usage line that starts with werk, before the verb runs", async () => {
    add("ran.ts", verbModule("ran", "", "io.out('ran');"));
    const r = await call("ran", "--nope");
    expect(r.code).toBe(2);
    expect(r.out).toBe("");
    expect(r.err).toContain("unknown flag --nope");
    expect(r.err.split("\n").at(-1)).toStartWith("werk ran");
  });

  test("a missing id exits 2", async () => {
    add("id.ts", verbModule("id", "positionals: [{ name: 'id', kind: 'id' }],", ""));
    expect((await call("id")).code).toBe(2);
  });
});

describe("arguments reach the verb", () => {
  test("#abc and abc are the same id and a text #abc is unchanged", async () => {
    add(
      "echo.ts",
      verbModule(
        "echo",
        "positionals: [{ name: 'id', kind: 'id' }], flags: [{ name: 'note', kind: 'text' }],",
        "io.out(call.positionals.id + '|' + call.flags.note);",
      ),
    );
    expect((await call("echo", "#abc", "--note", "#abc")).out).toBe("abc|#abc");
    expect((await call("echo", "abc", "--note", "#abc")).out).toBe("abc|#abc");
  });
});

describe("person-only verb", () => {
  beforeEach(() => add("p.ts", verbModule("p", "personOnly: true,", "io.out('ran');")));

  test("exits 1 without the person named as the actor", async () => {
    const r = await call("p");
    expect(r.code).toBe(1);
    expect(r.out).toBe("");
    expect(r.err).toContain("--actor you");
  });

  test("runs with the person named", async () => {
    expect(await call("p", "--actor", "you")).toEqual({ code: 0, out: "ran", err: "" });
  });
});

describe("start-up", () => {
  test("the launcher runs from source and exits with the verb's code", async () => {
    const proc = Bun.spawn(["bun", join(import.meta.dirname, "main.ts"), "help"], {
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(await proc.exited).toBe(0);
    expect(await new Response(proc.stdout).text()).toContain("werk");
    const bad = Bun.spawn(["bun", join(import.meta.dirname, "main.ts"), "nope"], {
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(await bad.exited).toBe(2);
  });
});
