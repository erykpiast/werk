// Held-out steps of build/27: `werk run` over a planned subtree, at the command line with the scripted agent.
import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { foldBoard } from "../server/board/fold";
import { loadBoardEventTypes } from "../server/board/load-events";
import { loadEventTypes } from "../server/map/load-events";
import {
  agents, boardEvents, boardNow, cleanup, columnOf, mainHead, makesFile, mergedBranches, plan,
  runToEnd, sleeps, spawnRun, ticketText, until,
} from "./lib27";

setDefaultTimeout(240000);
await loadBoardEventTypes();
await loadEventTypes();
afterAll(cleanup);

describe("27", () => {
  test("27.1 two independent tickets both merge", async () => {
    const c = await plan("b27-1", [
      { n: 1, text: ticketText({ touches: "alpha" }) },
      { n: 2, text: ticketText({ touches: "beta" }) },
    ]);
    const r = await runToEnd(c, ["run", "app"]);
    expect(r.err).toBe("");
    expect(columnOf(c, "app/1")).toBe("done");
    expect(columnOf(c, "app/2")).toBe("done");
    expect(mergedBranches(c)).toContain("werk-ticket/app/1");
    expect(mergedBranches(c)).toContain("werk-ticket/app/2");
    const ev = boardEvents(c);
    const started = ev.find((e) => e.type === "run_started");
    expect(started?.pid).toBe(r.pid);
    const ended = ev.find((e) => e.type === "run_ended");
    expect(ended?.run).toBe(started?.run);
    expect(ended?.how).toBe("finished");
    expect(String(ended?.reason)).toContain("every ticket is merged");
  });

  test("27.2 an unknown subtree name is refused", async () => {
    const c = await plan("b27-2", [{ n: 1, text: ticketText({ touches: "alpha" }) }]);
    const before = mainHead(c);
    const cols = JSON.stringify([...boardNow(c).tickets].map(([k, t]) => [k, t.column]));
    const r = await runToEnd(c, ["run", "nosuchtree"]);
    expect(r.code).not.toBe(0);
    expect(r.err).toContain("nosuchtree");
    expect(r.err.toLowerCase()).toMatch(/not found|no ticket|does not exist|no such/);
    expect(JSON.stringify([...boardNow(c).tickets].map(([k, t]) => [k, t.column]))).toBe(cols);
    expect(mainHead(c)).toBe(before);
  });

  test("27.3 tickets that share a module name build one after the other", async () => {
    const c = await plan("b27-3", [
      { n: 1, text: ticketText({ touches: "Map View" }) },
      { n: 2, text: ticketText({ touches: " map view " }) },
    ]);
    const r = await runToEnd(c, ["run", "app"]);
    expect(r.err).toBe("");
    const text = readFileSync(join(c.map, "board.jsonl"), "utf8").split("\n").filter(Boolean);
    let firstDoneAt = -1;
    let secondBuildingAt = -1;
    for (let i = 1; i <= text.length; i++) {
      const b = foldBoard(text.slice(0, i).join("\n") + "\n").board;
      const building = [...b.tickets.values()].filter((t) => t.column === "building").map((t) => t.id);
      expect(building.length).toBeLessThanOrEqual(1);
      const cols = (id: string) => b.tickets.get(id)?.column;
      if (firstDoneAt < 0 && (cols("app/1") === "done" || cols("app/2") === "done")) firstDoneAt = i;
      if (secondBuildingAt < 0 && building.length === 1) {
        const first = building[0];
        const other = first === "app/1" ? "app/2" : "app/1";
        // The ticket that builds second is the one that builds while the other is done.
        if (cols(other) === "done") secondBuildingAt = i;
      }
    }
    expect(firstDoneAt).toBeGreaterThan(0);
    expect(secondBuildingAt).toBeGreaterThan(firstDoneAt - 1);
    expect(columnOf(c, "app/1")).toBe("done");
    expect(columnOf(c, "app/2")).toBe("done");
  });

  test("27.4 a stuck ticket parks itself and its dependant only", async () => {
    const c = await plan("b27-4", [
      { n: 1, text: ticketText({ touches: "one", check: "stuck" }) },
      { n: 2, text: ticketText({ touches: "two" }), blockedBy: [1] },
      { n: 3, text: ticketText({ touches: "three" }) },
    ]);
    const r = await runToEnd(c, ["run", "app", "--cap", "1"]);
    expect(boardNow(c).tickets.get("app/1")?.column).toBe("blocked");
    expect(boardNow(c).tickets.get("app/1")?.reason).toStartWith("stuck:");
    expect(columnOf(c, "app/2")).toBe("blocked");
    expect(columnOf(c, "app/3")).toBe("done");
    expect(mergedBranches(c)).toContain("werk-ticket/app/3");
    const ended = boardEvents(c).find((e) => e.type === "run_ended");
    expect(ended).toBeDefined();
    const entry = JSON.stringify(ended);
    // The run ended entry itself lists the stuck ticket and the one that waits on it.
    expect(entry).toContain("app/1");
    expect(entry).toContain("app/2");
    expect(r.out).toContain("app/1");
  });

  test("27.5 a stopped run leaves nothing in building, and the next run builds those first", async () => {
    const c = await plan(
      "b27-5",
      [
        { n: 1, text: ticketText({ touches: "one" }) },
        { n: 2, text: ticketText({ touches: "two" }) },
        { n: 3, text: ticketText({ touches: "three" }) },
      ],
      sleeps,
    );
    const p = spawnRun(c, ["run", "app"], { WERK_BUILD_PARALLEL: "2" });
    await until("two tickets building", () => {
      const b = boardNow(c);
      return [...b.tickets.values()].filter((t) => t.column === "building").length === 2 && b.sessions !== undefined;
    });
    const inProgress = [...boardNow(c).tickets.values()].filter((t) => t.column === "building").map((t) => t.id).sort();
    p.kill("SIGTERM");
    await p.exited;
    const after = boardNow(c);
    for (const t of after.tickets.values()) expect(["building", "merging"]).not.toContain(t.column);
    for (const id of inProgress) {
      expect(after.tickets.get(id)?.column).toBe("ready");
      expect(after.tickets.get(id)?.reason).toMatch(/stop/i);
    }
    // Put the other ticket first, so only the stop reason can send the two in-progress tickets first.
    const other = ["app/1", "app/2", "app/3"].find((id) => !inProgress.includes(id)) as string;
    const { openBoard } = await import("../server/board/store");
    const board = await openBoard(c.map);
    board.write([{ type: "ticket_reordered", id: other, position: 0 }]);
    agents(c, makesFile);
    const mark = boardEvents(c).length;
    const r = await runToEnd(c, ["run", "app"], { WERK_BUILD_PARALLEL: "2" });
    expect(r.err).toBe("");
    const starts = boardEvents(c).slice(mark).filter((e) => e.type === "build_started");
    expect(starts.slice(0, 2).map((e) => e.id).sort()).toEqual(inProgress);
    for (const id of ["app/1", "app/2", "app/3"]) expect(columnOf(c, id)).toBe("done");
  });
});
