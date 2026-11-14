// Held-out steps of build/34: a run ends by itself on a digest. Real `werk run` with the scripted agent.
// The product has no rendered plan view of the digest; "the plan view shows" is read as the digest
// sections that the gate_opened event on the board carries, and that the run prints.
import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openBoard } from "../server/board/store";
import { setup } from "./lib-bind";
import {
  boardEvents,
  builders,
  type Ctx,
  cleanup,
  E2E,
  gates,
  launches,
  makesFile,
  pipelineEvents,
  planWith,
  runToEnd,
  type Section,
  seedSteps,
  STUCK,
  TEST_OK,
  touches,
  ticketText,
  werk,
} from "./lib34";

setDefaultTimeout(240000);
afterAll(cleanup);

const GREEN_ON_TREE = "ls *.txt >/dev/null 2>&1\n";
const ORDER = [
  /question/i,
  /parked/i,
  /decision/i,
  /review/i,
  /^merged tickets/i,
  /not built/i,
  /merged red/i,
  /held-out/i,
  /measures/i,
];

function sectionsOf(c: Ctx): Section[] {
  const g = gates(boardEvents(c));
  expect(g).toHaveLength(1);
  expect(g[0]?.gate).toBe("G2");
  return g[0]?.sections as Section[];
}
const bySection = (s: Section[], re: RegExp) => {
  const found = s.find((x) => re.test(x.title));
  expect(found, `section ${re}`).toBeDefined();
  return found as Section;
};
function expectOrder(s: Section[]) {
  const idx = ORDER.map((re) => s.findIndex((x) => re.test(x.title)));
  expect(idx.every((i) => i >= 0), JSON.stringify(s.map((x) => x.title))).toBe(true);
  expect([...idx].sort((a, b) => a - b)).toEqual(idx);
}

describe("34", () => {
  test("34.1 a run whose tickets all merge ends on a digest with the measures", async () => {
    const c = await planWith(
      "b34-1",
      `${TEST_OK}${E2E}`,
      [
        { n: 1, text: ticketText({ touches: "one" }) },
        { n: 2, text: ticketText({ touches: "two" }) },
        { n: 3, text: ticketText({ touches: "three" }) },
      ],
      makesFile,
    );
    seedSteps(c, "app/1", [{ id: "s1", text: "Given x\nWhen y\nThen z", script: GREEN_ON_TREE }]);
    const r = await runToEnd(c, ["run", "app"]);
    expect(r.code, r.out + r.err).toBe(0);
    for (const n of [1, 2, 3]) {
      expect(boardEvents(c).some((e) => e.type === "ticket_moved" && e.id === `app/${n}` && e.to === "done")).toBe(true);
    }
    // No arbiter started and no question was asked.
    const arbiters = (() => {
      try {
        return launches(c).filter((l) => l.type === "launch" && l.role === "arbiter");
      } catch {
        return [];
      }
    })();
    expect(arbiters).toHaveLength(0);
    expect(boardEvents(c).some((e) => e.type === "question_kept")).toBe(false);
    const s = sectionsOf(c);
    expectOrder(s);
    expect(bySection(s, /question/i).lines).toEqual(["none"]);
    // The final held-out run ran once on the final tree.
    const held = bySection(s, /held-out/i).lines.join("\n");
    expect(held).toMatch(/final tree \w+: 1 green, 0 red, 0 not run/);
    const finals = pipelineEvents(c).filter(
      (e) => e.type === "step_started" && String(e.run).startsWith("main-") && String(e.stepId).includes("-heldout-"),
    );
    expect(finals).toHaveLength(1);
    const m = bySection(s, /measures/i).lines;
    expect(m[0]).toMatch(/^pipeline [0-9a-f]{7}/);
    expect(m).toContain("arbiter: 0 starts (gap 0, dispute 0)");
    // The run printed the same digest.
    expect(r.out).toContain("arbiter: 0 starts (gap 0, dispute 0)");
    expect(r.out).toContain(m[0] as string);
    // The command line prints the measure lines of the digest.
    const printed = werk(c, "measures").out.split("\n");
    for (const line of m.slice(1)) expect(printed).toContain(line);
    const merged = bySection(s, /^merged tickets/i).lines;
    expect(merged).toHaveLength(3);
    for (const l of merged) expect(l).toMatch(/app\/\d: \d+ pass(es)?, \$\d+\.\d\d/);
  });

  test("34.2 a parked ticket and a red final step do not stop the run", async () => {
    const c = await planWith(
      "b34-2",
      `${TEST_OK}${STUCK}${E2E}`,
      [
        { n: 1, text: ticketText({ touches: "one", check: "stuck" }) },
        { n: 2, text: ticketText({ touches: "two" }), blockedBy: [1] },
        { n: 3, text: ticketText({ touches: "three" }) },
      ],
      makesFile,
    );
    seedSteps(c, "app/2", [
      { id: "red", text: "Given a\nWhen b\nThen red", script: "exit 1\n" },
      { id: "skip", text: "Given c\nWhen d\nThen skipped", notRun: "the test could not be bound" },
    ]);
    const r = await runToEnd(c, ["run", "app", "--cap", "1"]);
    const ev = boardEvents(c);
    expect(ev.some((e) => e.type === "run_ended" && e.how === "finished"), r.out + r.err).toBe(true);
    expect(ev.some((e) => e.type === "ticket_moved" && e.id === "app/3" && e.to === "done")).toBe(true);
    const s = sectionsOf(c);
    expectOrder(s);
    const parked = bySection(s, /parked/i).lines.join("\n");
    expect(parked).toMatch(/app\/1: .*stuck/);
    expect(parked).toMatch(/waiting on it: .*app\/2/);
    const held = bySection(s, /held-out/i).lines;
    const text = held.join("\n");
    expect(text).toMatch(/1 red, 1 not run/);
    const redAt = held.findIndex((l) => l.startsWith("red:"));
    const skipAt = held.findIndex((l) => l.startsWith("not run:"));
    expect(redAt).toBeGreaterThanOrEqual(0);
    expect(skipAt).toBeGreaterThan(redAt);
    expect(held[redAt + 1]).toContain("app/2 red");
    expect(held[skipAt + 1]).toContain("app/2 skip");
    // No new ticket and no move because of the red step.
    expect(ev.filter((e) => e.type === "ticket_planned").map((e) => e.id).sort()).toEqual(["app/1", "app/2", "app/3"]);
    expect(ev.filter((e) => e.type === "ticket_moved" && e.id === "app/2")).toHaveLength(1);
  });

  test("34.3 a red base check counts once in the main-line line", async () => {
    const c = await planWith(
      "b34-3",
      `test:\n\t@test -f fixed.txt || (echo "(fail) checkout totals"; exit 1)\n${E2E}`,
      [{ n: 1, text: ticketText({ touches: "one" }) }],
      makesFile,
    );
    // The first builder leaves the red test as it is. The follow-up ticket that the merge files fixes it.
    builders(c, [touches('touch "$(basename "$PWD").txt"'), touches("touch fixed.txt")]);
    seedSteps(c, "app/1", [{ id: "s1", text: "Given x\nWhen y\nThen z", script: GREEN_ON_TREE }]);
    const r = await runToEnd(c, ["run", "app"]);
    expect(r.code, r.out + r.err).toBe(0);
    const s = sectionsOf(c);
    const m = bySection(s, /measures/i).lines;
    expect(m).toContain("main line red: 1 of 2 checks (base 1 of 1, held-out 0 of 1)");
    const masked = bySection(s, /merged red/i).lines.join("\n");
    expect(masked).toContain("app/1");
    expect(masked).toContain("checkout totals");
  });

  test("34.4 the measures command prints the digest measures and the rise in passes", async () => {
    const c = await setup("b34-4", { tickets: [] });
    const board = await openBoard(c.map);
    const folder = join(c.map, "plans", "app", "tickets");
    mkdirSync(folder, { recursive: true });
    const stamp = { commit: "abc" };
    for (let n = 1; n <= 20; n++) {
      const id = `app/${n}`;
      const passes = n <= 10 ? 1 : 2;
      const pad = String(n).padStart(2, "0");
      // Tickets 5 and 15 have no story at all.
      const stories = n === 5 || n === 15 ? "" : "1";
      writeFileSync(join(folder, `${pad}-t.md`), ticketText().replace("stories: 1", `stories: ${stories}`));
      board.write([
        { type: "ticket_planned", id, title: `T${n}`, blocked_by: [] },
        { type: "ticket_moved", id, to: "building" },
        { type: "build_started", build: `b${n}`, id, pid: 2 ** 22 + 12345, cap: 3, stamp },
        ...Array.from({ length: passes }, (_, i) => ({
          type: "pass_recorded",
          build: `b${n}`,
          pass: i + 1,
          result: "green",
        })),
        { type: "ticket_moved", id, to: "merging" },
        { type: "ticket_moved", id, to: "done" },
      ]);
    }
    const r = werk(c, "measures");
    expect(r.code, r.err).toBe(0);
    const lines = r.out.split("\n");
    expect(lines).toContain("arbiter: 0 starts (gap 0, dispute 0)");
    expect(lines).toContain("main line red: 0 of 0 checks (base 0 of 0, held-out 0 of 0)");
    const passes = lines.find((l) => l.startsWith("passes per story"));
    expect(passes).toBeDefined();
    expect(passes).toContain("median 2 over the last 10 against 1 over the first 10");
    expect(passes).toContain("a rise of 20% or more");
  });

  test("34.5 a mistyped measures command is refused", async () => {
    const c = await planWith("b34-5", TEST_OK, [{ n: 1, text: ticketText({ touches: "one" }) }], makesFile);
    const run = await runToEnd(c, ["run", "app"]);
    expect(run.code, run.out + run.err).toBe(0);
    const r = werk(c, "measure");
    expect(r.code).not.toBe(0);
    expect(r.err).toMatch(/unknown/i);
    expect(r.out + r.err).not.toMatch(/^(arbiter: |main line red: |passes per story: |over the money line: )/m);
  });
});
