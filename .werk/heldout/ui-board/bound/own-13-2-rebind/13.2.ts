// ui-board/13 step 13.2: a building ticket is blue and names the running stage; a blocked ticket is amber and names its blockers.
import { assert, browser, check, hoursAgo, lineOf, noPassName, planAt, stamp, ticketUrl, withServer } from "./line-lib";
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

check("13.2", async () => {
  const b = await browser();
  try {
    await withServer(async (p, url) => {
      planAt(p, "app/1", "The building one", [], hoursAgo(9));
      planAt(p, "app/2", "The ready one", [], hoursAgo(9));
      planAt(p, "app/3", "The blocked one", ["app/1", "app/2"], hoursAgo(5));
      p.append(
        { type: "ticket_moved", id: "app/3", to: "blocked", reason: "waits on app/1 and app/2", at: hoursAgo(5) },
        { type: "ticket_moved", id: "app/1", to: "building", at: hoursAgo(8) },
        { type: "build_started", build: "bb1", id: "app/1", pid: 1, cap: 5, stamp },
        { type: "pass_recorded", build: "bb1", pass: 1, result: "red", gate: { kind: "check", name: "lint" }, class: "code", at: hoursAgo(7) },
        { type: "build_ended", build: "bb1", result: "capped", reason: "cap", at: hoursAgo(6) },
        { type: "build_started", build: "bb2", id: "app/1", pid: process.pid, cap: 5, stamp },
        { type: "session_started", session: "s2", pid: process.pid, log: "s2.log", ticket: "app/1" },
      );
      const dir = join(p.dir, ".werk");
      mkdirSync(dir, { recursive: true });
      appendFileSync(
        join(dir, "pipeline.jsonl"),
        `${JSON.stringify({ type: "step_started", run: "bb2", stepId: "c1", step: "check lint", at: new Date().toISOString() })}\n`,
      );
      const page = await b.newPage({ viewport: { width: 1500, height: 900 } });
      await page.goto(ticketUrl(url, "app/1"));
      const a = await lineOf(page);
      assert(a.role === "building", `blue colour role: ${a.role}`);
      assert(/2 - 1/.test(a.first) && /check/i.test(a.first), `first line names stage check with label 2 - 1: ${a.first}`);
      await page.goto(ticketUrl(url, "app/3"));
      await page.waitForFunction(() => document.querySelector('[data-ticket-view="app/3"]'), undefined, { timeout: 20000 });
      const c = await lineOf(page);
      assert(c.role === "blocked", `amber colour role: ${c.role}`);
      assert(/app\/1/.test(c.first) && /building/.test(c.first), `first line names app/1 building: ${c.first}`);
      assert(/app\/2/.test(c.first) && /ready/.test(c.first), `first line names app/2 ready: ${c.first}`);
      assert(/\b5 h\b/.test(c.second), `second line gives time blocked (5 h): ${c.second}`);
      assert(noPassName(`${c.first} ${c.second}`), `no pass-name word: ${c.first} / ${c.second}`);
    });
  } finally {
    await b.close();
  }
});
