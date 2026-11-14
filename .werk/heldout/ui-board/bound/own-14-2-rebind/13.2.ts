// ui-board/13 step 13.2: a building ticket is blue, a blocked ticket is amber.
import { assert, browser, check, hoursAgo, lineOf, noPassName, planAt, stamp, ticketUrl, withServer } from "./line-lib";

check("13.2", async () => {
  const b = await browser();
  try {
    await withServer(async (p, url) => {
      planAt(p, "app/1", "Search index builds", [], hoursAgo(9));
      planAt(p, "app/3", "Search query parses", [], hoursAgo(9));
      planAt(p, "app/2", "The blocked one", ["app/1", "app/3"], hoursAgo(9));
      p.append(
        // build 1 of app/1 ended; build 2 is the live one, its pass is 2 - 1.
        { type: "ticket_moved", id: "app/1", to: "building", at: hoursAgo(8) },
        { type: "build_started", build: "lb1", id: "app/1", pid: 1, cap: 2, stamp },
        { type: "pass_recorded", build: "lb1", pass: 1, result: "red", gate: { kind: "check", name: "lint" }, class: "code", at: hoursAgo(7) },
        { type: "build_ended", build: "lb1", result: "capped", reason: "cap", at: hoursAgo(6) },
        { type: "ticket_moved", id: "app/1", to: "ready", reason: "capped", at: hoursAgo(5) },
        { type: "ticket_moved", id: "app/1", to: "building", actor: "you", at: hoursAgo(1) },
        { type: "session_started", session: "lsess", pid: process.pid, log: "sessions/lsess.jsonl", ticket: "app/1" },
        { type: "build_started", build: "lb2", id: "app/1", pid: process.pid, cap: 2, stamp },
        { type: "ticket_moved", id: "app/2", to: "blocked", reason: "waits on 2 tickets", at: hoursAgo(2) },
      );
      const page = await b.newPage({ viewport: { width: 1500, height: 900 } });
      await page.goto(ticketUrl(url, "app/1"));
      const a = await lineOf(page);
      const misses: string[] = [];
      const soft = (fn: () => void) => { try { fn(); } catch (e) { misses.push((e as Error).message); } };
      soft(() => assert(a.role === "building", `blue colour role: ${JSON.stringify(a)}`));
      soft(() => assert(/2 - 1/.test(a.first), `first line has the label 2 - 1: ${a.first}`));
      soft(() => assert(/check/i.test(a.first), `first line names the check stage: ${a.first}`));
      soft(() => assert(noPassName(`${a.first} ${a.second}`), `no pass-name word: ${a.first} / ${a.second}`));
      await page.goto(ticketUrl(url, "app/2"));
      await page.waitForFunction(() => document.querySelector('[data-ticket-view="app/2"]'), undefined, { timeout: 20000 });
      const c = await lineOf(page);
      assert(c.role === "blocked", `amber colour role: ${c.role}`);
      assert(/app\/1\b.*building/.test(c.first), `first line names app/1 building: ${c.first}`);
      assert(/app\/3\b.*ready/.test(c.first), `first line names app/3 ready: ${c.first}`);
      assert(/2 h/.test(c.second), `second line gives the time blocked (2 h): ${c.second}`);
      assert(noPassName(`${c.first} ${c.second}`), `no pass-name word: ${c.first} / ${c.second}`);
      assert(misses.length === 0, misses.join(" | "));
    });
  } finally {
    await b.close();
  }
});
