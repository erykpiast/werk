// ui-board/05 step 05.2: Restart… lists what it ends and keeps, changes nothing until confirmed, and then archives the unfinished tickets.
import { assert, browser, check, livePid, mapCard, moved, planCardOf, project, serve, toDone, until } from "./resume-lib";
import { SPEC, ticketText } from "./lib";
import { setTarget } from "./plan-run-lib";
import { threeTicketScript } from "./resume-lib";

check("05.2", async () => {
  const b = await browser();
  const live = livePid();
  const p = project();
  let server: Awaited<ReturnType<typeof serve>> | undefined;
  try {
    setTarget(p);
    p.play(threeTicketScript("app", ticketText, SPEC));
    const planned = p.run("plan", "app");
    assert(planned.code === 0, `plan: ${planned.err}${planned.out}`);
    const ids = p.events().filter((e) => e.type === "ticket_planned").map((e) => e.id);
    assert(ids.join() === "app/1,app/2,app/3", `three tickets planned: ${ids}`);
    p.append(...toDone("app/1"), moved("app/2", "building"));
    p.append({ type: "build_started", build: "b-app-2", id: "app/2", pid: live.pid, cap: 5, stamp: { commit: "abc" } });
    server = await serve(p);
    const url = server.url;
    const page = await b.newPage({ viewport: { width: 1800, height: 900 } });
    await page.goto(`${url}/board`);
    const col = (name: string) => page.locator(`[data-column="${name}"]`);
    const inCol = async (id: string, name: string) => (await col(name).locator(`[data-ticket="${id}"]`).count()) === 1;
    await until("tickets in their columns", async () => (await inCol("app/2", "building")) && (await inCol("app/3", "ready")) && (await inCol("app/1", "done")));
    const card = planCardOf(page, "app");
    await card.waitFor({ timeout: 20000 });
    await card.locator('[data-action="restart"]').click();
    const confirm = page.locator('[data-part="restart-confirm"]');
    await confirm.waitFor({ timeout: 10000 });
    const text = (await confirm.innerText()).replace(/\s+/g, " ");
    const line = (kind: string) => confirm.locator(`[data-end="${kind}"]`).allInnerTexts();
    const builds = (await line("build")).join(" | ");
    const tickets = (await line("ticket")).join(" | ");
    assert(/cancel/i.test(builds) && /app\/2/.test(builds) && !/app\/3|app\/1/.test(builds), `lists the build of ticket 2 as cancelled: ${builds}`);
    assert(/archive/i.test(tickets) && /app\/2/.test(tickets) && /app\/3/.test(tickets) && !/app\/1\b/.test(tickets), `lists tickets 2 and 3 as archived: ${tickets}`);
    const kept = (await line("done")).join(" ");
    assert(/1 done ticket stays/i.test(kept) || /\bstay/.test(kept), `lists ticket 1 as kept: ${kept}`);
    assert(/app\/1/.test(text) || /1 done/.test(text), `ticket 1 appears as kept: ${text}`);
    assert((await inCol("app/2", "building")) && (await inCol("app/3", "ready")), "board unchanged while the confirmation is open");
    await confirm.locator('[data-answer="cancel"]').click();
    await until("the confirmation closes", async () => (await confirm.count()) === 0);
    await Bun.sleep(500);
    assert((await inCol("app/2", "building")) && (await inCol("app/3", "ready")), "board unchanged after dismiss");
    assert(!p.events().some((e) => e.type === "ticket_archived"), "no archive after dismiss");

    const mapPage = await b.newPage({ viewport: { width: 1800, height: 900 } });
    await mapPage.goto(`${url}/map/app`);
    const hero = mapCard(mapPage, "app");
    await hero.waitFor({ timeout: 20000 });
    await hero.locator('[data-action="restart"]').click();
    const c2 = mapPage.locator('[data-part="restart-confirm"]');
    await c2.waitFor({ timeout: 10000 });
    await c2.locator('[data-answer="confirm"]').click();
    await until("tickets 2 and 3 archived", () => {
      const a = p.events().filter((e) => e.type === "ticket_archived").map((e) => e.id);
      return a.includes("app/2") && a.includes("app/3");
    }, 30000);
    const archived = p.events().filter((e) => e.type === "ticket_archived").map((e) => e.id);
    assert(!archived.includes("app/1"), `ticket 1 not archived: ${archived}`);
    await page.reload();
    await until("ticket 1 stays in done", async () => await inCol("app/1", "done"), 20000);
    const arch = (id: string) => page.locator(`[data-ticket="${id}"] [data-part="ticket-archived"]`).count();
    await until("tickets 2 and 3 show archived", async () => (await arch("app/2")) === 1 && (await arch("app/3")) === 1, 20000);
    assert((await arch("app/1")) === 0, "ticket 1 is not archived");
    assert(await inCol("app/1", "done"), "ticket 1 stays in done");
  } finally {
    live.stop();
    await server?.stop();
    p.done();
    await b.close();
  }
});
