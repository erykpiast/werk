// Held-out steps of build/26: `werk build app/1` with scripted agents and a stored held-out step.
import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { loadBoardEventTypes } from "../server/board/load-events";
import { loadEventTypes } from "../server/map/load-events";
import {
  WRONG_PASSWORD, alwaysGreen, binderLaunches, boardEvents, builderMessages, cleanup, edit, heldOutEvents,
  keptText, needsPage, reply, report, scenario, storedSteps, werk,
} from "./lib26";

setDefaultTimeout(240000);
await loadBoardEventTypes();
await loadEventTypes();
afterAll(cleanup);

const stepOf = (e: Record<string, any>, id: string) => (e.steps as any[]).find((s) => s.step === id);
const passes = (c: Parameters<typeof boardEvents>[0]) =>
  boardEvents(c).filter((e) => e.type === "pass_recorded").map((e) => e.result);

describe("26", () => {
  test("26.1 a red step fails the pass and the next brief holds the step text only", async () => {
    const testCode = needsPage("sign-in");
    const c = await scenario({
      prefix: "b26-1",
      steps: [{ id: "s1", text: WRONG_PASSWORD }],
      builder: [
        reply(edit("ok.txt", "yes\n"), edit("page.txt", "home\n")),
        reply(edit("page.txt", "sign-in\n")),
      ],
      binder: [[edit("held-out/s1.e2e.ts", testCode), report([{ step: "s1", status: "bound" }])]],
    });
    const r = werk(c, "build", "app/1");
    expect(r.code).toBe(0);
    const held = heldOutEvents(boardEvents(c));
    expect(held.length).toBeGreaterThanOrEqual(1);
    expect(held[0]?.pass).toBe(1);
    expect(stepOf(held[0] as any, "s1")?.result).toBe("red");
    expect(passes(c)[0]).toBe("red");
    const messages = builderMessages(c);
    expect(messages.length).toBeGreaterThanOrEqual(2);
    expect(messages[1]).toContain(WRONG_PASSWORD);
    expect(messages[1]).not.toContain("PAGE_WRONG");
    expect(messages[1]).not.toContain("existsSync");
    expect(messages[1]).not.toContain("process.exit");
    expect(messages[0]).not.toContain(WRONG_PASSWORD);
  });

  test("26.2 a step red on two passes in a row leaves the gate and the pass is green", async () => {
    const c = await scenario({
      prefix: "b26-2",
      steps: [{ id: "s1", text: WRONG_PASSWORD }],
      builder: [reply(edit("ok.txt", "yes\n")), reply(edit("ok2.txt", "yes\n"))],
      binder: [[edit("held-out/s1.e2e.ts", "process.exit(1);\n"), report([{ step: "s1", status: "bound" }])]],
    });
    expect(werk(c, "build", "app/1").code).toBe(0);
    let held = heldOutEvents(boardEvents(c));
    expect(held.map((h) => h.pass)).toEqual([1, 2]);
    expect(stepOf(held[1] as any, "s1")?.result).toBe("red");
    expect(passes(c)).toEqual(["red", "green"]);
    expect(storedSteps(c)[0]?.left).toBeTruthy();
    // A later pass of the ticket does not run that step.
    const before = held.length;
    const launchesBefore = binderLaunches(c).length;
    const board = await (await import("../server/board/store")).openBoard(c.map);
    board.write([
      { type: "ticket_moved", id: "app/1", to: "ready", reason: "again" },
    ]);
    const again = werk(c, "build", "app/1");
    expect(again.code).toBe(0);
    expect(passes(c).length).toBeGreaterThan(2);
    held = heldOutEvents(boardEvents(c));
    for (const h of held.slice(before)) expect(stepOf(h as any, "s1")).toBeUndefined();
    expect(binderLaunches(c).length).toBe(launchesBefore);
  });

  test("26.3 a step that is also green on the base commit leaves the gate", async () => {
    const c = await scenario({
      prefix: "b26-3",
      steps: [{ id: "s1", text: "Given a person\nWhen the person opens the product\nThen the person sees the product" }],
      builder: [reply(edit("ok.txt", "yes\n"))],
      binder: [[edit("held-out/s1.e2e.ts", alwaysGreen), report([{ step: "s1", status: "bound" }])]],
    });
    expect(werk(c, "build", "app/1").code).toBe(0);
    const held = heldOutEvents(boardEvents(c));
    expect(held).toHaveLength(1);
    const s = stepOf(held[0] as any, "s1");
    expect(s?.result).toBe("green");
    expect(String(s?.left)).toContain("base commit");
    expect(storedSteps(c)[0]?.left).toContain("base commit");
    expect(passes(c)).toEqual(["green"]);
  });

  const KEPT_RED = needsPage("sign-in");
  const SECOND = "Given a\nWhen b\nThen c";

  test("26.4a a red kept test is bound again and a green new test replaces it", async () => {
    const fresh = "// the new test\nprocess.exit(0);\n";
    const c = await scenario({
      prefix: "b26-4a",
      steps: [{ id: "s1", text: SECOND }],
      kept: { "s1.e2e.ts": KEPT_RED },
      builder: [reply(edit("ok.txt", "yes\n"))],
      binder: [[edit("held-out/s1.e2e.ts", `${fresh}`), report([{ step: "s1", status: "bound" }])]],
    });
    expect(werk(c, "build", "app/1").code).toBe(0);
    const held = heldOutEvents(boardEvents(c));
    expect(held).toHaveLength(1);
    expect(stepOf(held[0] as any, "s1")?.result).toBe("green");
    expect(passes(c)).toEqual(["green"]);
    expect(keptText(c, "s1")).toBe(fresh);
    expect(binderLaunches(c)).toHaveLength(1);
    // The binder's prompt holds the step text and not the old test.
    const msg = JSON.stringify(
      (await import("./lib26")).launches(c).filter((l) => l.role === "binder" && l.type === "message"),
    );
    expect(msg).toContain("Given a");
    expect(msg).not.toContain("PAGE_WRONG");
    expect(msg).not.toContain("existsSync");
  });

  test("26.4b a red kept test and a red new test leave the step red with both outputs", async () => {
    const bad = "console.log('NEW_TEST_FAILED');\nprocess.exit(1);\n";
    const kept = "console.log('KEPT_TEST_FAILED');\nprocess.exit(1);\n";
    const c = await scenario({
      prefix: "b26-4b",
      steps: [{ id: "s1", text: SECOND }],
      kept: { "s1.e2e.ts": kept },
      builder: [reply(edit("ok.txt", "yes\n")), reply(edit("ok2.txt", "yes\n"))],
      binder: [
        [edit("held-out/s1.e2e.ts", bad), report([{ step: "s1", status: "bound" }])],
        [edit("held-out/s1.e2e.ts", bad), report([{ step: "s1", status: "bound" }])],
      ],
    });
    expect(werk(c, "build", "app/1").code).toBe(0);
    const held = heldOutEvents(boardEvents(c));
    expect(held.length).toBeGreaterThanOrEqual(1);
    const first = stepOf(held[0] as any, "s1");
    expect(first?.result).toBe("red");
    const text = JSON.stringify(first);
    expect(text).toContain("KEPT_TEST_FAILED");
    expect(text).toContain("NEW_TEST_FAILED");
    // One bind at most for each run.
    expect(binderLaunches(c).length).toBeLessThanOrEqual(held.length);
    expect(passes(c)[0]).toBe("red");
  });

  test("26.5 a not-run step does not fail the pass and is tried on the next candidate", async () => {
    const c = await scenario({
      prefix: "b26-5",
      steps: [
        { id: "s1", text: "Given a\nWhen b\nThen c" },
        { id: "s2", text: "Given d\nWhen e\nThen f" },
      ],
      kept: { "s1.e2e.ts": needsPage("ok") },
      builder: [
        reply(edit("ok.txt", "yes\n"), edit("page.txt", "ok\n")),
        reply(edit("ok2.txt", "yes\n")),
      ],
      binder: [
        [report([{ step: "s2", status: "binder-error", note: "no locator" }])],
        [edit("held-out/s2.e2e.ts", needsPage("ok")), report([{ step: "s2", status: "bound" }])],
      ],
    });
    expect(werk(c, "build", "app/1").code).toBe(0);
    let held = heldOutEvents(boardEvents(c));
    expect(held).toHaveLength(1);
    expect(stepOf(held[0] as any, "s1")?.result).toBe("green");
    expect(stepOf(held[0] as any, "s2")?.result).toBe("not-run");
    expect(passes(c)).toEqual(["green"]);
    const s2 = storedSteps(c).find((s) => s.id === "s2");
    expect(s2?.left).toBeUndefined();
    expect(s2?.notRun).toBeUndefined();
    // The next candidate: the ticket builds again and the step is tried again.
    const board = await (await import("../server/board/store")).openBoard(c.map);
    board.write([
      { type: "ticket_moved", id: "app/1", to: "ready", reason: "again" },
    ]);
    expect(werk(c, "build", "app/1").code).toBe(0);
    held = heldOutEvents(boardEvents(c));
    expect(held.length).toBeGreaterThanOrEqual(2);
    expect(stepOf(held.at(-1) as any, "s2")?.result).toBe("green");
    expect(binderLaunches(c)).toHaveLength(2);
  });
});
