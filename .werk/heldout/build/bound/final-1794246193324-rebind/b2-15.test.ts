// Held-out steps of build/15: the grader of a green pass. A real `werk build` runs against the fake
// agent; the grader replies come from a script, and the launch record shows what the grader was asked.
import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import {
  boardEvents,
  type Ctx,
  cleanup,
  edit,
  launches,
  main,
  okReply,
  pipelineEvents,
  result,
  setup,
  werk,
} from "./lib-bind";

setDefaultTimeout(120000);
afterAll(cleanup);

const ticket = (
  criteria: string[],
  cites = "a",
  build = "Make ok.txt exist.",
) => `title: Thing ticket
cites: ${cites}
blocked_by:
stories: 1
touches: thing

## What to build

${build}

## Acceptance criteria

${criteria.map((c) => `- [ ] ${c}`).join("\n")}

## Checks

- \`make test\`
`;

const verdict = (line: string, score: number, gap = "") => ({ line, score, gap });
const grade = (...verdicts: object[]) => [
  { event: { ...result(), result: JSON.stringify({ verdicts }) } },
];
const text = (t: string) => [{ event: { ...result(), result: t } }];

/** A project whose ticket has the given criteria and cites no card, with the scripted builder and grader. */
async function project(opts: {
  criteria: string[];
  builder?: object[][];
  grader: object[][];
  cites?: string;
  build?: string;
  cards?: string[];
}): Promise<Ctx> {
  const c = await setup("b15", { builder: opts.builder });
  for (const id of opts.cards ?? []) {
    for (const step of [
      [
        "add",
        id,
        "--title",
        `Card ${id.toUpperCase()}`,
        "--why",
        "A reason.",
        "--status",
        "open",
        "--who",
        "me",
      ],
      ["kill", id, "--form", "revisit"],
      ["status", id, "decided"],
      ["accept", id, "--actor", "you"],
    ]) {
      const r = werk(c, ...step);
      if (r.code !== 0) throw new Error(`${step.join(" ")}: ${r.err}${r.out}`);
    }
  }
  writeFileSync(
    join(c.map, "plans", "app", "tickets", "01-thing.md"),
    ticket(opts.criteria, opts.cites ?? "a", opts.build),
  );
  writeScript(c, opts.builder ?? [okReply(edit("ok.txt", "yes\n"))], opts.grader);
  return c;
}
function writeScript(c: Ctx, builder: object[][], grader: object[][]) {
  mkdirSync(c.work, { recursive: true });
  writeFileSync(
    c.script,
    JSON.stringify({ roles: { builder: { replies: builder }, grader: { replies: grader }, reviewer: { replies: Array.from({ length: 12 }, () => text(JSON.stringify({ findings: [] }))) } } }),
  );
}
const build = (c: Ctx, ...extra: string[]) => werk(c, "build", "app/1", ...extra);
const passes = (c: Ctx) => boardEvents(c).filter((e) => e.type === "pass_recorded");
const msgs = (c: Ctx, role: string) =>
  launches(c).filter((l) => l.type === "message" && l.role === role) as { text: string }[];
/** The ids under "## Lines" of a grader prompt. */
const linesOf = (prompt: string) =>
  (prompt.split("## Lines\n\n")[1] ?? "")
    .split("\n## ")[0]
    .split("\n")
    .map((l) => /^- (\S+) \(/.exec(l)?.[1])
    .filter(Boolean);

const free = (port: number) =>
  new Promise<boolean>((resolve) => {
    const s = createServer();
    s.once("error", () => resolve(false));
    s.listen(port, "127.0.0.1", () => s.close(() => resolve(true)));
  });

/** The text of the board view that this checkout's server gives for the project of `c`. */
async function boardView(c: Ctx): Promise<string> {
  const first = Number(process.env.WERK_PORT_FIRST);
  const last = Number(process.env.WERK_PORT_LAST);
  const offset = Math.floor(Math.random() * (last - first + 1));
  for (let i = 0; i <= last - first; i++) {
    const port = first + ((offset + i) % (last - first + 1));
    if (!(await free(port))) continue;
    const proc = Bun.spawn([process.execPath, main, "serve", "--dev", "--port", String(port)], {
      cwd: c.dir,
      env: c.env,
      stdout: "ignore",
      stderr: "ignore",
    });
    try {
      const url = `http://127.0.0.1:${port}/api/board`;
      const end = Date.now() + 40000;
      while (Date.now() < end && proc.exitCode === null) {
        try {
          const res = await fetch(url);
          if (res.status === 200) return await res.text();
        } catch {}
        await new Promise((r) => setTimeout(r, 200));
      }
    } finally {
      proc.kill();
    }
  }
  throw new Error("no server started");
}

const GAP = "the empty list is still sent";

describe("15", () => {
  test("15.1 a failed criterion fails the pass and its gap reaches the next brief", async () => {
    const c = await project({
      criteria: ["ok.txt exists.", "The list is not sent when it is empty."],
      builder: [okReply(edit("ok.txt", "yes\n")), okReply()],
      grader: [
        grade(verdict("c1", 2, GAP), verdict("c2", 4), verdict("scope", 5)),
        grade(verdict("c1", 4), verdict("c2", 4), verdict("scope", 5)),
      ],
    });
    const r = build(c);
    expect(r.code).toBe(0);
    const [first] = passes(c);
    expect(first.result).toBe("red");
    expect(first.grade.lines.find((l: any) => l.id === "c1")).toMatchObject({
      pass: false,
      score: 2,
      gap: GAP,
    });
    expect(first.grade.lines.find((l: any) => l.id === "c2")).toMatchObject({
      pass: true,
      score: 4,
    });
    const builder = msgs(c, "builder");
    expect(builder).toHaveLength(2);
    expect(builder[1].text).toContain(GAP);
    // The pipeline view: the red pass must reach the page's data, with its result.
    const view = await boardView(c);
    expect(view).toContain(String(first.build));
    expect(view).toMatch(/"(result|state)":\s*"red"/);
  });

  test("15.2 a line the grader leaves out is asked for once, then left out", async () => {
    const c = await project({
      criteria: ["C1 holds.", "C2 holds.", "C3 holds."],
      grader: [grade(verdict("c1", 4), verdict("c3", 4), verdict("scope", 5)), grade()],
    });
    const r = build(c);
    expect(r.code).toBe(0);
    const asked = msgs(c, "grader");
    expect(asked).toHaveLength(2);
    expect(linesOf(asked[0].text)).toEqual(["c1", "c2", "c3", "scope"]);
    expect(linesOf(asked[1].text)).toEqual(["c2"]);
    const [record] = passes(c);
    expect(record.result).toBe("green");
    expect(record.grade.lines.map((l: any) => l.id)).toEqual(["c1", "c3", "scope"]);
    expect(record.grade.lines.every((l: any) => l.pass)).toBe(true);
    expect(record.grade.missing).toEqual(["c2"]);
  });

  test("15.3 a missing line that gets a fail on the second ask fails the pass", async () => {
    const c = await project({
      criteria: ["C1 holds.", "C2 holds.", "C3 holds."],
      builder: [okReply(edit("ok.txt", "yes\n")), okReply()],
      grader: [
        grade(verdict("c1", 4), verdict("c3", 4), verdict("scope", 5)),
        grade(verdict("c2", 1, "C2 is not met: the list is empty")),
        grade(verdict("c1", 4), verdict("c2", 4), verdict("c3", 4), verdict("scope", 5)),
      ],
    });
    const r = build(c);
    expect(r.code).toBe(0);
    const [first] = passes(c);
    expect(first.result).toBe("red");
    expect(first.grade.lines.find((l: any) => l.id === "c2")).toMatchObject({
      pass: false,
      gap: "C2 is not met: the list is empty",
    });
    const builder = msgs(c, "builder");
    expect(builder).toHaveLength(2);
    expect(builder[1].text).toContain("C2 is not met: the list is empty");
  });

  test("15.4 an unreadable grader answer is a judge defect that costs no pass", async () => {
    // Pass 1: no readable verdict. Passes 2 to 6: the grader fails c1, five counted red passes.
    const failC1 = grade(verdict("c1", 1, "ok.txt is thin"), verdict("scope", 5));
    const c = await project({
      criteria: ["ok.txt exists."],
      builder: [okReply(edit("ok.txt", "yes\n")), ...Array.from({ length: 5 }, () => okReply())],
      grader: [text("I cannot say."), failC1, failC1, failC1, failC1, failC1],
    });
    const r = build(c, "--cap", "5");
    expect(r.code).toBe(1);
    const records = passes(c);
    expect(records[0]).toMatchObject({ result: "red", cause: "judge-defect" });
    expect(records[0].grade).toBeUndefined();
    // The defect cost nothing: five counted red passes follow before the cap of 5 ends the build.
    expect(records).toHaveLength(6);
    expect(records.slice(1).every((p) => p.result === "red" && p.cause === "judge")).toBe(true);
    const ended = boardEvents(c).find((e) => e.type === "build_ended");
    expect(ended?.result).toBe("capped");
    // The pipeline view draws that pass in grey with a cross: the page's data must name the defect.
    const view = await boardView(c);
    expect(view).toContain("judge-defect");
  });

  describe("15.5", () => {
    const base = {
      criteria: ["ok.txt exists."],
      cites: "a,b",
      cards: ["a", "b"],
      build: "Make ok.txt exist. Also write extra.txt.",
    };
    const first = grade(
      verdict("c1", 4),
      verdict("card:a", 2, "an empty list is still sent"),
      verdict("card:b", 4),
      verdict("card:what", 4),
      verdict("scope", 5),
    );

    test("15.5 a later grade checks earlier gaps", async () => {
      const c = await project({
        ...base,
        builder: [okReply(edit("ok.txt", "yes\n")), okReply(edit("extra.txt", "x\n"))],
        grader: [
          first,
          grade(
            verdict("c1", 4),
            verdict("card:a", 4),
            verdict("card:b", 2, "an old small detail"),
            verdict("card:what", 4),
      verdict("scope", 5),
          ),
        ],
      });
      const r = build(c);
            expect(r.code).toBe(0);
      const [one, two] = passes(c);
      expect(one.result).toBe("red");
      expect(one.grade.lines.find((l: any) => l.id === "card:a").pass).toBe(false);
      expect(one.grade.lines.find((l: any) => l.id === "card:b").pass).toBe(true);
      const [, second] = msgs(c, "grader");
      expect(second.text).toContain("- card:a failed (2): an empty list is still sent");
      expect(second.text).toContain("- card:b passed (4)");
      expect(second.text).toContain("fails only for a regression");
      expect(two.result).toBe("green");
      // B scored low for a detail the first grade did not name, with no regression flag: B stays passed.
      expect(two.grade.lines.find((l: any) => l.id === "card:b")).toMatchObject({ pass: true });
      expect(two.grade.lines.find((l: any) => l.id === "card:a")).toMatchObject({ pass: true });
    });

    test("15.5 the grader of a later build gets the last grade and the What to build text", async () => {
      const c = await project({
        ...base,
        builder: [okReply(edit("ok.txt", "yes\n"))],
        grader: [first],
      });
      build(c, "--cap", "1");
      // The fake picks a reply by launch count of the role: pad the used launch.
      writeScript(
        c,
        [[], okReply(edit("extra.txt", "x\n"))],
        [
          [],
          grade(verdict("c1", 4), verdict("card:a", 4), verdict("card:b", 4), verdict("card:what", 4),
      verdict("scope", 5)),
        ],
      );
      const r = build(c);
      expect(r.code).toBe(0);
      const prompts = msgs(c, "grader");
      expect(prompts).toHaveLength(2);
      expect(prompts[1].text).toContain("- card:a failed (2): an empty list is still sent");
      expect(prompts[1].text).toContain("- card:b passed (4)");
      expect(prompts[1].text).toContain(
        "## What to build\n\nMake ok.txt exist. Also write extra.txt.",
      );
      expect(prompts[1].text).toContain(
        "A behaviour that What to build asks for in prose is in scope.",
      );
      const last = passes(c).at(-1);
      expect(last?.result).toBe("green");
    });
  });
});
