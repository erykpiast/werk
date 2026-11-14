// Held-out steps of build/29: the run guard, and the restart verb, at the command line.
import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { foldBoard } from "../server/board/fold";
import { loadBoardEventTypes } from "../server/board/load-events";
import { loadEventTypes } from "../server/map/load-events";
import { agents, sleeps } from "./lib27";
import {
  branches, buildStarted, cleanup, eventsOf, fiveColumns, folderSnapshot, git, moved, planned, planDir,
  project, runStarted, runToEnd, werk, write, writeFolder, DEAD_PID,
} from "./lib29";

setDefaultTimeout(240000);
await loadBoardEventTypes();
await loadEventTypes();
afterAll(cleanup);

const boardText = (c: { map: string }) => readFileSync(join(c.map, "board.jsonl"), "utf8");
const runsStarted = (c: Parameters<typeof eventsOf>[0]) => eventsOf(c).filter((e) => e.type === "run_started");

describe("29", () => {
  test("29.1 a run refuses while a run is in progress on the parent subtree", async () => {
    const c = await project("b29-1");
    const live = Bun.spawn(["sleep", "120"]);
    try {
      await write(c, planned("invoices", 1), planned("billing", 1), runStarted("run-billing", "billing", live.pid));
      const startsBefore = runsStarted(c).length;
      const r = await runToEnd(c, ["run", "invoices"]);
      expect(r.code).toBe(1);
      expect(r.err).toContain("billing");
      expect(r.err).toContain(String(live.pid));
      expect(runsStarted(c).length).toBe(startsBefore);

      const folder = writeFolder(c, "billing", [1]);
      const snap = folderSnapshot(folder);
      const boardBefore = boardText(c);
      const p = await runToEnd(c, ["ticket", "place", folder, "--spec", join(planDir(c, "billing"), "spec.md"), "--subtree", "billing"]);
      expect(p.code).toBe(1);
      expect(p.err).toContain("billing");
      expect(p.err).toContain(String(live.pid));
      expect(folderSnapshot(folder)).toBe(snap);
      expect(boardText(c)).toBe(boardBefore);
    } finally {
      live.kill();
    }
  });

  test("29.2 a run on a child does not block the sibling of its parent", async () => {
    const c = await project("b29-2");
    const live = Bun.spawn(["sleep", "120"]);
    try {
      writeFolder(c, "support", [1]);
      await write(c, planned("invoices", 1), planned("support", 1), runStarted("run-invoices", "invoices", live.pid));
      const r = await runToEnd(c, ["run", "support"]);
      expect(r.code).not.toBe(1);
      const ev = eventsOf(c);
      const at = ev.findIndex((e) => e.type === "run_started" && e.subtree === "support");
      expect(at).toBeGreaterThan(-1);
      expect(ev[at].pid).toBe(r.pid);
      const b = foldBoard(`${ev.slice(0, at + 1).map((e) => JSON.stringify(e)).join("\n")}\n`).board;
      const open = Object.values(b.runs ?? {}).filter((x) => x.ended === undefined).map((x) => x.subtree);
      expect(open.sort()).toEqual(["invoices", "support"]);
    } finally {
      live.kill();
    }
  });

  test("29.3 a restart without confirm lists what it would end and changes nothing", async () => {
    const c = await project("b29-3");
    await fiveColumns(c, "invoices", true, DEAD_PID);
    writeFolder(c, "invoices", [1, 2, 3, 4, 5]);
    const before = boardText(c);
    const r = await runToEnd(c, ["restart", "invoices"]);
    expect(r.code).toBe(0);
    expect(r.out).toContain("b1");
    expect(r.out).toContain("b2");
    expect(r.out).toMatch(/cancel/);
    expect(r.out).toContain("invoices/1");
    expect(r.out).toContain("invoices/2");
    expect(r.out).toContain("invoices/3");
    expect(r.out).toContain("invoices/4");
    for (const line of r.out.split("\n")) {
      if (/archive/.test(line)) expect(line).not.toContain("invoices/5");
    }
    expect(r.out).toMatch(/confirm/);
    expect(boardText(c)).toBe(before);
    expect(runsStarted(c)).toHaveLength(0);
  });

  test("29.4 a confirmed restart archives unfinished tickets, keeps done ones and starts a run", async () => {
    const c = await project("b29-4");
    git(c.target, "branch", "werk-ticket/invoices/1");
    git(c.target, "branch", "werk-ticket/invoices/4");
    await write(
      c,
      ...[1, 2, 3, 4].map((n) => planned("invoices", n)),
      moved("invoices/1", "building"),
      buildStarted("b1", "invoices/1", DEAD_PID),
      moved("invoices/3", "blocked", { reason: "waits" }),
      moved("invoices/4", "building"),
      moved("invoices/4", "merging"),
      moved("invoices/4", "done"),
      runStarted("run-old", "invoices", DEAD_PID),
    );
    writeFolder(c, "invoices", [1, 2, 3, 4]);
    agents(c, [{ run: { command: 'touch "$(basename "$PWD").txt"' } }, { event: { type: "result", total_cost_usd: 0.1, usage: { input_tokens: 1, output_tokens: 1 } } }]);
    const r = await runToEnd(c, ["restart", "invoices", "--confirm"]);
    expect(r.err).not.toContain("Refused");
    const ev = eventsOf(c);
    const ended = ev.find((e) => e.type === "build_ended" && e.build === "b1");
    expect(ended).toBeDefined();
    expect(branches(c)).toContain("werk-ticket/invoices/1");
    const archived = ev.filter((e) => e.type === "ticket_archived");
    expect(archived.map((e) => e.id).sort()).toEqual(["invoices/1", "invoices/2", "invoices/3"]);
    for (const e of archived) {
      expect(e.actor).toBe("restart");
      expect(e.reason).toBe("restart");
    }
    expect(branches(c)).toContain("werk-ticket/invoices/4");
    const b = foldBoard(boardText(c)).board;
    expect(b.tickets.get("invoices/4")?.column).toBe("done");
    expect(b.tickets.get("invoices/4")?.archived).toBeFalsy();
    const replanned = ev.filter((e) => e.type === "ticket_planned" && !["1", "2", "3", "4"].includes(String(e.id).split("/")[1]));
    expect(replanned.length).toBeGreaterThan(0);
    const started = runsStarted(c).filter((e) => e.run !== "run-old");
    expect(started).toHaveLength(1);
    expect(started[0].pid).toBe(r.pid);
  });

  test("29.5 a restart on a subtree the product does not have shows a not-found message", async () => {
    const c = await project("b29-5");
    await fiveColumns(c, "invoices", false, DEAD_PID);
    const before = boardText(c);
    const r = await runToEnd(c, ["restart", "invoices/archive", "--confirm"]);
    expect(r.code).not.toBe(0);
    expect(`${r.err}${r.out}`.toLowerCase()).toContain("invoices/archive");
    expect(`${r.err}${r.out}`.toLowerCase()).toMatch(/not found|no such|does not exist|no card|no ticket/);
    expect(boardText(c)).toBe(before);
    expect(runsStarted(c)).toHaveLength(0);
  });
});
