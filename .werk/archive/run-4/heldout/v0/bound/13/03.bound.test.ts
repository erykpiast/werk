import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appendRaw, logLines, logPath, werk, werkAt, withMap, MAIN } from "./bind-lib.ts";
import { withAppCopy } from "../tests/helpers/app-copy.ts";

// Step 03.1: the map has what and how from the start; the agent works in a folder inside the project.
test("03.1 an agent proposes a ghost card and reads it back", () =>
  withMap(async (dir) => {
    const sub = join(dir, "src", "deep");
    mkdirSync(sub, { recursive: true });
    const what = await werk(sub, "show", "what");
    expect(what.code).toBe(0);
    const how = await werk(sub, "show", "how");
    expect(how.code).toBe(0);
    const add = await werk(sub, "add", "seat-count", "--title", "Seat count", "--why", "Billing needs it", "--body", "Count the seats.");
    expect(add.code).toBe(0);
    expect(add.out).toContain("proposed");
    const show = await werk(sub, "show", "seat-count");
    expect(show.code).toBe(0);
    expect(show.out).toContain("Seat count");
    expect(show.out).toContain("why: Billing needs it");
    expect(show.out).toContain("Count the seats.");
    expect(show.out).toContain("kind: card");
    expect(show.out).toContain("status: open");
    expect(show.out).toContain("who:");
    expect(show.out).toContain("children:");
    expect(show.out).toContain("[ghost]");
    expect(show.out).toContain("parent: what");
    expect(show.out).not.toMatch(/rollup/i);
  }));

test("03.2 a second add of the same id is refused and the log does not grow", () =>
  withMap(async (dir) => {
    await werk(dir, "add", "seat-count", "--title", "First title");
    const before = logLines(dir);
    const again = await werk(dir, "add", "seat-count", "--title", "Second title");
    expect(again.code).toBe(1);
    expect(again.err).toContain("already in the map");
    expect(logLines(dir).length).toBe(before.length);
    const show = await werk(dir, "show", "seat-count");
    expect(show.out).toContain("First title");
    expect(show.out).not.toContain("Second title");
  }));

test("03.3 an id works with a hash sign, and a hash sign in text stays", () =>
  withMap(async (dir) => {
    await werk(dir, "add", "seat-count", "--title", "Seat count");
    const plain = await werk(dir, "show", "seat-count");
    const hashed = await werk(dir, "show", "#seat-count");
    expect(hashed.code).toBe(0);
    expect(hashed.out).toBe(plain.out);
    const add = await werk(dir, "add", "#invoice-pdf", "--title", "Fix #12 in the PDF");
    expect(add.code).toBe(0);
    expect(add.out).toContain("proposed");
    const show = await werk(dir, "show", "invoice-pdf");
    expect(show.out).toContain("Fix #12 in the PDF");
  }));

test("03.4 a call werk cannot read exits 2 with a usage line that starts with werk", () =>
  withMap(async (dir) => {
    await werk(dir, "add", "seed", "--title", "Seed");
    const before = logLines(dir).length;
    const bad = await werk(dir, "add", "seat-count", "--title", "T", "--nosuchflag", "x");
    expect(bad.code).toBe(2);
    const usage = [...bad.out.split("\n"), ...bad.err.split("\n")].find((l) => /usage/i.test(l)) ?? "";
    expect(usage).toMatch(/^(Usage: )?werk /);
    expect(logLines(dir).length).toBe(before);
    const top = await werk(dir, "show");
    expect(top.code).toBe(0);
    expect(top.out).toContain("card what");
    const bare = realpathSync(mkdtempSync(join(tmpdir(), "werk-nomap-")));
    try {
      const none = await werk(bare, "show");
      expect(none.code).not.toBe(0);
      expect(`${none.out}${none.err}`).toMatch(/no map/i);
    } finally {
      rmSync(bare, { recursive: true, force: true });
    }
  }));

test("03.5 one bad log line gets a warning and the map still shows", () =>
  withMap(async (dir) => {
    await werk(dir, "add", "seat-count", "--title", "Seat count");
    appendRaw(dir, `${JSON.stringify({ type: "added", id: "bad", title: "Bad", parent: "no-such-card" })}\n`);
    await werk(dir, "add", "invoice-pdf", "--title", "Invoice PDF");
    const lines = readFileSync(logPath(dir), "utf8").split("\n").filter(Boolean);
    expect(lines.length).toBe(3);
    const raw = readFileSync(logPath(dir), "utf8");
    const show = await werk(dir, "show", "invoice-pdf");
    expect(show.code).toBe(0);
    const out = show.out.split("\n");
    expect(out[0]).toMatch(/^warning: .*2/);
    expect(out[0]).toContain("no-such-card");
    expect(show.out.match(/warning/g)?.length).toBe(1);
    expect(out.slice(1).join("\n")).toContain("card invoice-pdf  [ghost]");
    expect(show.out).toContain("parent: what");
    expect(readFileSync(logPath(dir), "utf8")).toBe(raw);
    const other = await werk(dir, "show", "seat-count");
    expect(other.out.split("\n")[0]).toBe(out[0]);
    expect(other.out).toContain("card seat-count");
  }));

test("03.6 a new verb module appears in help with no other change", () =>
  withAppCopy(async (app) => {
    const bin = join(app, "dist", "werk");
    const build = () => {
      const r = Bun.spawnSync(["bun", "build", "--compile", "--splitting", "server/cli/main.ts", ...[...new Bun.Glob("*.ts").scanSync(join(app, "server/cli/verbs"))].filter((f) => !f.endsWith(".test.ts")).map((f) => `server/cli/verbs/${f}`), "--outfile", "dist/werk"], { cwd: app });
      if (r.exitCode !== 0) throw new Error(`bundle failed: ${r.stderr.toString()}`);
    };
    const help = async (cwd: string) => {
      const child = Bun.spawn([bin, "help"], { cwd, stdout: "pipe", stderr: "pipe" });
      const [out, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
      expect(code).toBe(0);
      return out;
    };
    await withMap(async (dir) => {
      build();
      const first = await help(dir);
      expect(first).toContain("werk add <id>");
      expect(first).toContain("werk show");
      expect(first).not.toContain("zz-new-verb");
      writeFileSync(join(app, "server/cli/verbs/zz-new-verb.ts"), `import { register } from "../registry.ts";\nregister({ name: "zz-new-verb", summary: "A new verb", positionals: [], flags: [{ name: "flag", type: "text" }], run() {} });\n`);
      build();
      const second = await help(dir);
      expect(second).toContain("werk zz-new-verb [--flag <text>]");
      expect(second).toContain("werk add <id>");
      expect(second).toContain("werk show");
      const cmds = second.split("\n").filter((l) => /^\s+\S+ .*<|^\s+werk /.test(l) && /werk /.test(l));
      for (const l of second.split("\n")) if (/^\s{4}\S/.test(l)) expect(l.trim().startsWith("werk")).toBe(true);
      expect(cmds.length).toBeGreaterThan(0);
    });
  }));
