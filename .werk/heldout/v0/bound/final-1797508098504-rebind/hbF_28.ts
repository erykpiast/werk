// v0/28 steps: the card page sections (kill criteria, link lists, trace, notes) in a browser on a copy of the base project.
import { check, logPath, run, T } from "./hbF_serve.ts";
import { readFileSync } from "node:fs";

const scenario = process.argv[2] as string;
const norm = (s: string) => s.replace(/\s+/g, " ").trim();
const position = (page: import("@playwright/test").Page, selector: string) =>
  page.locator(selector).first().evaluate((el) => el.getBoundingClientRect().top + scrollY);

await run(async ({ url, page }) => {
  if (scenario === "28.1") {
    await page.goto(`${url}/map/i`);
    const hero = page.locator('[data-hero="i"]');
    await hero.waitFor({ timeout: T });
    const section = page.locator('[data-section="kills"]');
    await section.waitFor({ timeout: T });
    check((await position(page, '[data-hero="i"]')) < (await position(page, '[data-section="kills"]')), "hero comes before the kill criteria");
    const rows = section.locator("[data-kill]");
    check((await rows.count()) === 2, `two rows: ${await rows.count()}`);
    const first = rows.nth(0);
    const second = rows.nth(1);
    check((await first.getAttribute("data-kill")) === "1" && (await second.getAttribute("data-kill")) === "2", "rows in recorded order");
    for (const [i, row] of [first, second].entries()) {
      check((await row.locator('[data-tag="kill-state"]').count()) === 1, `row ${i + 1} has a state chip`);
      check((await row.locator('[data-tag="kill-trigger"]').count()) === 1, `row ${i + 1} has a trigger chip`);
    }
    const t1 = norm(await first.innerText());
    const t2 = norm(await second.innerText());
    check(t1.includes("2027-01-31") && t1.includes("Review the invoice layout"), `row 1 is the review date: ${t1}`);
    for (const w of ["disputes per month", "billing db", "above 5", "30 days", "20"]) check(t2.includes(w), `row 2 holds "${w}": ${t2}`);
    check((await first.locator("[data-fallback]").count()) === 0, "the review date row has no fallback link");
    const link = second.locator('[data-fallback="i:opt0"]');
    check((await link.count()) === 1, "the metric row links to the fallback option");
    check((await link.getAttribute("href")) === "/map/i%3Aopt0" || (await link.getAttribute("href")) === "/map/i:opt0", `fallback href: ${await link.getAttribute("href")}`);
    check(norm(await link.innerText()).includes("Show a total only"), "the link names the option");
    const before = readFileSync(logPath, "utf8");
    const at = page.url();
    await first.click();
    await second.click();
    await page.waitForTimeout(300);
    check(page.url() === at, `the page stays the same: ${page.url()}`);
    check(readFileSync(logPath, "utf8") === before, "the card records no change");
  } else if (scenario === "28.2") {
    await page.goto(`${url}/map/d`);
    await page.locator('[data-hero="d"]').waitFor({ timeout: T });
    const empty = page.locator('[data-kill-empty="decided"]');
    await empty.waitFor({ timeout: T });
    check((await empty.locator('[data-mark="no-kill"]').count()) === 1, "the unchallenged ring shows");
    check(/Nothing marks when to revisit/.test(await empty.innerText()), `the words: ${await empty.innerText()}`);
    check((await page.locator("[data-kill]").count()) === 0, "no kill rows");
    await page.goto(`${url}/map/o`);
    await page.locator('[data-hero="o"]').waitFor({ timeout: T });
    const dashed = page.locator('[data-kill-empty="open"]');
    await dashed.waitFor({ timeout: T });
    check(norm(await dashed.innerText()).includes("No kill criterion is recorded yet"), `the open words: ${await dashed.innerText()}`);
    const border = await dashed.evaluate((el) => getComputedStyle(el).borderTopStyle);
    check(border === "dashed", `the row is dashed: ${border}`);
    check((await page.locator('[data-kill-empty="decided"]').count()) === 0, "no decided-style row on an open card");
    const before = readFileSync(logPath, "utf8");
    const at = page.url();
    await dashed.click();
    await page.waitForTimeout(300);
    check(page.url() === at && readFileSync(logPath, "utf8") === before, "a click changes nothing");
  } else if (scenario === "28.3") {
    await page.goto(`${url}/map/i`);
    await page.locator('[data-hero="i"]').waitFor({ timeout: T });
    const refines = page.locator('[data-links="refines"]');
    check(/^refines$/i.test((await refines.locator("h3").textContent())?.trim() ?? ""), "a Refines list");
    const app = refines.locator('[data-link-row="app"]');
    check(norm(await app.innerText()).includes("#app") && norm(await app.innerText()).includes("The app"), `Refines row: ${await app.innerText()}`);
    const dep = page.locator('[data-links="depends_on"]');
    check(/Depends on/i.test(await dep.locator("h3").innerText()), "a Depends on list");
    const s = dep.locator('[data-link-row="s"]');
    const st = norm(await s.innerText());
    check(st.includes("#s") && st.includes("We bill per seat") && st.includes("Counts seats"), `Depends on row: ${st}`);
    const dby = page.locator('[data-links="depended_on"]');
    check(/Depend on this card/i.test(await dby.locator("h3").innerText()), "a Depend on this card list");
    const p = dby.locator('[data-link-row="p"]');
    const pt = norm(await p.innerText());
    check(pt.includes("#p") && pt.includes("Reads the seat count"), `Depend on this card row: ${pt}`);
    check((await page.locator('[data-links="evidence"]').count()) === 0, "no Evidence list");
    check((await page.getByRole("heading", { name: "Evidence" }).count()) === 0, "no Evidence heading");
    const sub = await position(page, '[data-section="subcards"]');
    for (const l of ["refines", "depends_on", "depended_on"]) check(sub < (await position(page, `[data-links="${l}"]`)), `sub-cards come before ${l}`);
  } else if (scenario === "28.4") {
    await page.goto(`${url}/map/i`);
    await page.locator('[data-hero="i"]').waitFor({ timeout: T });
    const trace = page.locator('[data-trace="stale"]');
    await trace.waitFor({ timeout: T });
    const text = norm(await trace.innerText());
    const reopened = (await import("./hbF_serve.ts")).logLines().find((e) => e.type === "map:reopened" && e.id === "s");
    const day = String(reopened?.at ?? "").slice(0, 10);
    check(day.length === 10, `the log holds the reopen: ${JSON.stringify(reopened)}`);
    check(text.includes(`STALE from #s, invalidated, ${day}`), `the trace head: ${text}`);
    check(text.includes("Charging moves to usage."), `the reopen reason: ${text}`);
    check(text.includes("Counts seats"), `the link reason: ${text}`);
    check((await position(page, '[data-trace="stale"]')) < (await position(page, '[data-links="depends_on"]')), "the trace is before the Depends on list");
    const notes = page.locator('[data-section="notes"]');
    check(norm(await notes.innerText()).includes("Check the seat count with finance"), "the note shows");
    const nt = await position(page, '[data-section="notes"]');
    for (const sel of ['[data-links="depends_on"]', '[data-trace="stale"]', '[data-hero="i"]']) check((await position(page, sel)) < nt, `the note is after ${sel}`);
    const lastPanel = await page.locator('[data-page="card"] [data-panel]').last().getAttribute("data-panel");
    check(lastPanel === "notes", `the notes are the last panel: ${lastPanel}`);
  } else if (scenario === "28.5") {
    const response = await page.goto(`${url}/map/i/extra`);
    await page.waitForTimeout(500);
    const text = await page.locator("body").innerText();
    check(/not found|no card|not exist/i.test(text), `a not-found message: ${text.slice(0, 300)}`);
    check((await page.locator('[data-hero="i"]').count()) === 0, "the card page is not shown");
    check(response?.status() === 404, `status ${response?.status()}`);
  }
});
