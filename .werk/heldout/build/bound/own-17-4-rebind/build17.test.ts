// Held-out steps of build/17: the failure class of a red pass, the retry cap and the free passes,
// at the command line with the scripted agent. The pipeline view reads /api/board.
import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { createServer } from "node:net";
import {
  boardEvents,
  type Ctx,
  cleanup,
  edit,
  launches,
  main,
  okReply,
  setup,
  werk,
} from "./lib-bind";

setDefaultTimeout(180000);
afterAll(cleanup);

// The red output depends on the mode that a pass writes into the worktree.
const MAKEFILE = `test:
\t@m=$$(cat mode.txt 2>/dev/null); case "$$m" in env*) echo "fork failed: Cannot allocate memory"; exit 1;; disk*) echo "write error: No space left on device"; exit 1;; x*) echo "(fail) adds an item"; exit 1;; *) echo "(fail) test $$m"; exit 1;; esac
`;
const MAKEFILE_DISK = "test:\n\t@echo 'write error: No space left on device'; exit 1\n";

const code = (n: string) => okReply(edit("mode.txt", `code ${n}\n`));
const env = (n: string) => okReply(edit("mode.txt", `env ${n}\n`));

const passes = (c: Ctx) => boardEvents(c).filter((e) => e.type === "pass_recorded");
const ended = (c: Ctx) => boardEvents(c).filter((e) => e.type === "build_ended");
const classes = (c: Ctx) => passes(c).map((p) => p.class);
const counted = (c: Ctx) =>
  passes(c).filter((p) => p.result === "red" && ["code", "judge", "looping"].includes(p.class))
    .length;
const builderTexts = (c: Ctx) =>
  launches(c)
    .filter((l) => l.type === "message" && l.role === "builder")
    .map((l) => l.text as string);
const build = (c: Ctx, cap = "5") => werk(c, "build", "app/1", "--cap", cap);

async function freePort(): Promise<number> {
  const first = Number(process.env.WERK_PORT_FIRST);
  const last = Number(process.env.WERK_PORT_LAST);
  const offset = Math.floor(Math.random() * (last - first + 1));
  for (let i = 0; i <= last - first; i++) {
    const port = first + ((offset + i) % (last - first + 1));
    const ok = await new Promise<boolean>((res) => {
      const s = createServer();
      s.once("error", () => res(false));
      s.listen(port, "127.0.0.1", () => s.close(() => res(true)));
    });
    if (ok) return port;
  }
  throw new Error("no free port");
}

/** The page's data of the board: what the pipeline view draws from. */
async function boardView(c: Ctx): Promise<string> {
  const port = await freePort();
  const proc = Bun.spawn([process.execPath, main, "serve", "--dev", "--port", String(port)], {
    cwd: c.dir,
    env: c.env,
    stdout: "ignore",
    stderr: "ignore",
  });
  try {
    const end = Date.now() + 40000;
    while (Date.now() < end && proc.exitCode === null) {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/api/board`);
        if (res.status === 200) return await res.text();
      } catch {}
      await new Promise((r) => setTimeout(r, 200));
    }
  } finally {
    proc.kill();
  }
  throw new Error("no server started");
}

describe("build/17", () => {
  test("17.1 a pass that fails on an exhausted machine is free", async () => {
    const c = await setup("b17-1", {
      makefile: MAKEFILE,
      builder: [code("1"), code("2"), code("3"), code("4"), env("5"), code("6")],
    });
    const r = build(c);
    expect(r.code).toBe(1);
    expect(classes(c)).toEqual(["code", "code", "code", "code", "env", "code"]);
    expect(passes(c).every((p) => p.result === "red")).toBe(true);
    // The exhausted pass was free: the build went on to a sixth pass and ended at its cap there.
    expect(passes(c)).toHaveLength(6);
    expect(counted(c)).toBe(5);
    expect(ended(c)[0]?.result).toBe("capped");
    expect(ended(c)[0]?.reason).toContain("retry cap");
    // The pipeline view must carry the class of the pass, which draws the grey cross.
    expect(await boardView(c)).toContain('"env"');
  });

  test("17.2 six free passes in a row end the build", async () => {
    const c = await setup("b17-2", {
      makefile: MAKEFILE_DISK,
      builder: Array.from({ length: 8 }, () => okReply()),
    });
    const r = build(c);
    expect(r.code).toBe(1);
    expect(passes(c)).toHaveLength(6);
    expect(classes(c)).toEqual(Array.from({ length: 6 }, () => "env"));
    expect(counted(c)).toBe(0);
    expect(ended(c)[0]?.reason).toContain("free-pass ceiling");
    expect(await boardView(c)).toContain('"env"');
  });

  test("17.3 counted passes carry into the next build and only a person's move resets them", async () => {
    const first = [code("1"), code("2"), code("3"), ...[4, 5, 6, 7, 8, 9].map((n) => env(`${n}`))];
    const c = await setup("b17-3", {
      makefile: MAKEFILE,
      builder: [
        ...first,
        // Second build: with 3 counted passes carried, two more counted passes end it at the cap of 5.
        code("10"),
        code("11"),
        code("12"),
        code("13"),
        // Third build after a person's move: a full cap of 5.
        code("20"),
        code("21"),
        code("22"),
        code("23"),
        code("24"),
        code("25"),
      ],
    });
    build(c);
    expect(passes(c)).toHaveLength(9);
    expect(counted(c)).toBe(3);
    expect(ended(c)[0]?.reason).toContain("free-pass ceiling");
    build(c);
    const second = passes(c).slice(9);
    expect(second.map((p) => p.class)).toEqual(["code", "code"]);
    expect(ended(c)[1]?.reason).toContain("retry cap");
    // Nothing but a person's move gives the cap back: here the build itself moved the ticket.
    // A person moves the ticket to blocked and back to ready.
    const m1 = werk(c, "ticket", "move", "app/1", "--to", "blocked", "--reason", "wait", "--actor", "you");
    expect(m1.code).toBe(0);
    const m2 = werk(c, "ticket", "move", "app/1", "--to", "ready", "--reason", "go", "--actor", "you");
    expect(m2.code).toBe(0);
    const before = passes(c).length;
    build(c);
    const third = passes(c).slice(before);
    expect(third).toHaveLength(5);
    expect(third.map((p) => p.class)).toEqual(["code", "code", "code", "code", "code"]);
    expect(ended(c)[2]?.reason).toContain("retry cap");
    // The earlier passes are still on record.
    expect(passes(c)).toHaveLength(before + 5);
    expect(passes(c).slice(0, 9).map((p) => p.build)).toEqual(
      Array.from({ length: 9 }, () => ended(c)[0]?.build),
    );
    expect(await boardView(c)).toContain('"env"');
  });

  test("17.4 a pass that repeats an earlier pass is warned once and then stopped", async () => {
    const c = await setup("b17-4", {
      makefile: MAKEFILE,
      builder: [
        okReply(edit("mode.txt", "other\n")),
        okReply(edit("mode.txt", "x\n")),
        okReply(),
        okReply(),
        okReply(),
      ],
    });
    const r = build(c, "9");
    expect(r.code).toBe(1);
    expect(passes(c)).toHaveLength(4);
    expect(ended(c)[0]?.reason).toContain("no progress");
    const texts = builderTexts(c);
    expect(texts).toHaveLength(4);
    expect(texts[2]).not.toContain("repeats an earlier pass");
    expect(texts[3]).toContain("repeats an earlier pass");
    expect(texts[3]).toContain("different approach");
    const moves = boardEvents(c).filter((e) => e.type === "ticket_moved" && e.id === "app/1");
    expect(moves[moves.length - 1]).toMatchObject({ to: "ready" });
    expect(String(moves[moves.length - 1]?.reason)).toContain("no progress");
  });

  test("17.5 a builder that names a spec gap does not make its pass free", async () => {
    const gap = [
      {
        event: {
          type: "result",
          total_cost_usd: 0.1,
          usage: { input_tokens: 1, output_tokens: 1 },
          result: "The cause is a spec gap: the ticket does not say what the list holds.",
        },
      },
    ];
    const c = await setup("b17-5", {
      makefile: MAKEFILE,
      builder: [code("1"), code("2"), [edit("mode.txt", "code 3\n"), ...gap]],
    });
    build(c, "5");
    expect(passes(c).slice(0, 3).map((p) => p.result)).toEqual(["red", "red", "red"]);
    expect(classes(c).slice(0, 3)).toEqual(["code", "code", "code"]);
    expect(
      passes(c)
        .slice(0, 3)
        .filter((p) => ["code", "judge", "looping"].includes(p.class)),
    ).toHaveLength(3);
    expect(await boardView(c)).toContain('"code"');
  });
});
