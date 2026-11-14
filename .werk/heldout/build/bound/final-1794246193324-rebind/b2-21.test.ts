// Held-out steps of build/21: the arbiter answers a gap, keeps a question, and rules on a dispute.
// Real `werk build` and `werk run` processes with the scripted agent of this checkout.
import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadBoardEventTypes } from "../server/board/load-events";
import { openBoard } from "../server/board/store";
import { loadEventTypes } from "../server/map/load-events";
import { countedPasses, ticketPasses } from "../server/pipeline/cap-counter";
import {
  FAILS, NEEDS_DECISION, PASS, SORT, arbiterSteps, boardEvents, boardNow, build, builderTexts, causeCmd,
  cleanup, decidedByName, edit, git, graderTexts, json, launches, passes, pipelineEvents, project, reply,
  review, verdict, grade, script, byRole,
} from "./lib21b";
import { agents, makesFile, plan, runToEnd, ticketText } from "./lib27";

setDefaultTimeout(240000);
await loadBoardEventTypes();
await loadEventTypes();
afterAll(cleanup);
const many = (item: object[], n = 12) => Array.from({ length: n }, () => item);

describe("21", () => {
  test("21.1 a gap is answered with the recommended option and the pass is free", async () => {
    const c = await project("b21-1", {
      builder: [reply(edit("ok.txt", "yes\n")), reply(edit("sorted.txt", "by name\n"))],
      grader: [NEEDS_DECISION, PASS],
      arbiter: [decidedByName],
    });
    const r = build(c, "5");
    expect(r.err + r.out).toContain("after 2 pass(es)");
    expect(r.code).toBe(0);
    // The pipeline view: an arbiter step with the cause gap.
    expect(arbiterSteps(c).map((s) => s.cause)).toEqual(["gap"]);
    // The board: a run decision that names the recommended option.
    const decisions = boardNow(c).decisions ?? [];
    expect(decisions).toHaveLength(1);
    expect(decisions[0]?.rule).toContain("by name");
    const ev = boardEvents(c).find((e) => e.type === "decision_recorded") as any;
    expect(ev.options[ev.chosen].label).toBe("by name");
    expect(ev.options[ev.chosen].recommended ?? SORT.options[ev.chosen]?.recommended).toBe(true);
    // The brief of pass 2 holds the decision.
    const texts = builderTexts(c);
    expect(texts).toHaveLength(2);
    expect(texts[1]).toContain(decisions[0]?.rule as string);
    expect(texts[0]).not.toContain("Sort the list by name.");
    // Pass 1 costs nothing.
    const [first] = passes(c);
    expect(first).toMatchObject({ result: "red", class: "person-gap" });
    const folded = boardNow(c);
    const { records } = ticketPasses(folded.passLog ?? [], "app/1");
    expect(countedPasses(records)).toHaveLength(0);
    // Pass 2 builds the diff to the decision, and the grader of pass 2 holds the decision too.
    expect(passes(c)[1]).toMatchObject({ result: "green" });
    expect(git(c.target, "show", "werk-ticket/app/1:sorted.txt")).toContain("by name");
    expect(graderTexts(c)[1]).toContain("Sort the list by name.");
  });

  test("21.2 a gap that no option can rank ends the build with the question kept", async () => {
    const c = await plan("b21-2", [
      { n: 1, text: ticketText({ touches: "alpha" }) },
      { n: 2, text: ticketText({ touches: "beta" }) },
      { n: 3, text: ticketText({ touches: "gamma" }), blockedBy: [1] },
    ]);
    const question = "Which account receives the payout?";
    const needs = grade(
      {
        ...verdict("c1", 2, "the payout account is not named and no such account exists"),
        decision: {
          question,
          options: [{ label: "the main account" }, { label: "the escrow account" }],
        },
      },
      verdict("scope", 5),
    );
    const blocked = json({ verdict: "blocked", reason: "the account does not exist" });
    agents(c, makesFile);
    script(c, {
      builder: many(makesFile),
      grader: [needs, ...many(PASS)],
      arbiter: [blocked],
    });
    const r = await runToEnd(c, ["run", "app"], { WERK_BUILD_PARALLEL: "1" });
    const board = boardNow(c);
    // The build ends and the ticket is blocked with the question as the reason.
    const t1 = board.tickets.get("app/1");
    expect(t1?.column).toBe("blocked");
    expect(t1?.reason).toContain(question);
    expect(boardEvents(c).find((e) => e.type === "build_ended" && e.result === "question")).toBeDefined();
    // The board keeps the question.
    expect(board.questions?.[0]).toMatchObject({ ticket: "app/1", question, reason: "the account does not exist" });
    // The digest lists the question first.
    const lines = r.out.split("\n");
    const parked = lines.findIndex((l) => l.startsWith("parked:"));
    expect(parked).toBeGreaterThanOrEqual(0);
    expect(lines[parked]).toContain(question);
    expect(lines.slice(0, parked).some((l) => l.includes("app/3"))).toBe(false);
    // A ticket that does not need it still builds; the one that needs it waits.
    expect(board.tickets.get("app/2")?.column).toBe("done");
    expect(board.tickets.get("app/3")?.column).not.toBe("done");
    expect(r.out).toContain("app/3");
  });

  test("21.3 a finding disputed twice is waived and no longer fails the ticket", async () => {
    const c = await project("b21-3", {
      builder: [
        reply(edit("ok.txt", "yes\n")),
        reply({ run: { command: causeCmd("false finding") } }),
        reply(edit("two.txt", "2\n")),
      ],
      grader: [FAILS, FAILS, FAILS, FAILS],
      arbiter: [json({ ruling: "waive", reason: "the criterion asks for no such test" })],
    });
    const r = build(c, "5");
    expect(r.code).toBe(0);
    expect(arbiterSteps(c).map((s) => s.cause)).toEqual(["dispute"]);
    const ruling = boardEvents(c).find((e) => e.type === "ruling_recorded") as any;
    expect(ruling).toMatchObject({ line: "c1", ruling: "waive", reason: "the criterion asks for no such test" });
    expect(boardNow(c).rulings?.[0]).toMatchObject({ ticket: "app/1", line: "c1", ruling: "waive" });
    const [, second] = passes(c);
    expect(second.result).toBe("green");
    expect(second.grade.lines.find((l: any) => l.id === "c1")).toMatchObject({ pass: true });
    // A later build of the ticket: the grader fails c1 again and it does not fail the ticket.
    const before = graderTexts(c).length;
    (await openBoard(c.map)).write([{ type: "ticket_moved", id: "app/1", to: "ready", reason: "build again" }]);
    const again = build(c, "5");
    expect(again.code).toBe(0);
    const later = graderTexts(c).slice(before);
    expect(later.length).toBeGreaterThan(0);
    expect(later[0]).toContain("waive");
    const last = passes(c).at(-1);
    expect(last?.result).toBe("green");
    expect(last?.grade.lines.find((l: any) => l.id === "c1")).toMatchObject({ pass: true });
    expect(boardNow(c).rulings).toHaveLength(1);
    // The digest of a run lists the ruling: the run over the same story prints it and writes it to run_ended.
    const d = await plan("b21-3d", [{ n: 1, text: ticketText({ touches: "alpha" }) }]);
    const touch = { run: { command: 'touch "$(basename "$PWD").txt"' } };
    script(d, {
      builder: [reply(touch), reply(touch, { run: { command: causeCmd("false finding") } }), reply(touch)],
      grader: [FAILS, FAILS, FAILS, FAILS],
      arbiter: [json({ ruling: "waive", reason: "the criterion asks for no such test" })],
    });
    const run = await runToEnd(d, ["run", "app"]);
    expect(boardEvents(d).some((e) => e.type === "ruling_recorded" && e.ruling === "waive")).toBe(true);
    const ended = boardEvents(d).find((e) => e.type === "run_ended");
    expect(run.out + JSON.stringify(ended)).toContain("the criterion asks for no such test");
  });

  test("21.4 an upheld finding stays and the builder is told", async () => {
    const c = await project("b21-4", {
      builder: [
        reply(edit("ok.txt", "yes\n")),
        reply({ run: { command: causeCmd("false finding") } }),
        reply(edit("three.txt", "3\n")),
      ],
      grader: [FAILS, FAILS, PASS],
      arbiter: [json({ ruling: "uphold", reason: "the grader reads the criterion right" })],
    });
    const r = build(c, "5");
    expect(r.code).toBe(0);
    expect(boardEvents(c).find((e) => e.type === "ruling_recorded")).toMatchObject({
      ruling: "uphold",
      reason: "the grader reads the criterion right",
    });
    expect(builderTexts(c)[2]).toContain("The arbiter upheld this finding");
    // The finding is not waived: pass 2 stays red, and pass 3 is graded on c1.
    const [, second, third] = passes(c);
    expect(second.result).toBe("red");
    expect(second.grade.lines.find((l: any) => l.id === "c1")).toMatchObject({ pass: false });
    expect(third.grade.lines.map((l: any) => l.id)).toContain("c1");
    expect(graderTexts(c)[2]).toContain("c1");
  });

  test("21.5 findings in one area on two passes in a row make a decision pass", async () => {
    const finding = {
      area: "export",
      severity: "HIGH",
      file: "export.csv",
      line: 1,
      impact: "the export format is not fixed",
      fix: "choose a format",
    };
    const decide = `werk decide app/1 --question "Which export format?" --option "csv — plain" --option "json — typed" --chosen "csv" --rule "Export as csv." --why "plain" --review "a client needs json" --card what`;
    const c = await project(
      "b21-5",
      {
        builder: [
          reply(edit("ok.txt", "1\n")),
          reply(edit("export.csv", "2\n")),
          reply({ run: { command: decide } }, edit("export.csv", "3\n")),
        ],
        grader: many(PASS),
        reviewer: [review(finding), review(finding), review()],
      },
      "Export the list",
      "The export format is chosen.",
    );
    const r = build(c, "5");
    expect(r.code).toBe(0);
    const [first, second, third] = builderTexts(c);
    expect(first).not.toContain("This is a decision pass");
    expect(second).not.toContain("This is a decision pass");
    expect(third).toContain("This is a decision pass");
    expect(third).toContain("State the question, list the answers you see, and record the one a careful engineer would recommend");
    // The board shows the decision that pass 3 records.
    const decisions = boardNow(c).decisions ?? [];
    expect(launches(c).find((l) => l.type === "run" && l.launch === 3)?.code).toBe(0);
    expect(decisions).toHaveLength(1);
    expect(decisions[0]?.rule).toContain("Export as csv.");
  });
});
