// v0/30 steps: ghosts, proposals and the two writes of the page, in a real browser on a copy of the base project.
import { readFileSync } from "node:fs";
import { chromium, type Page } from "@playwright/test";
import { check, fakeEnv, post, run, scratch, startServer, tokenOf, until, werkRun, work, type Server } from "./b_common";

const scenario = process.argv[2] as string;
const ok = (...args: string[]): string => {
  const r = werkRun(undefined, work, ...args);
  if (r.code !== 0) throw new Error(`FAIL: werk ${args.join(" ")} exit ${r.code}: ${r.out}${r.err}`);
  return r.out;
};
const card = (id: string, title: string, parent = "what", body = "") => {
  ok("add", id, "--title", title, "--why", `Why of ${id}.`, "--parent", parent, ...(body === "" ? [] : ["--body", body]));
  ok("accept", id, "--actor", "you");
};
const ghost = (id: string, title: string, parent: string) => ok("add", id, "--title", title, "--why", `Why of ${id}.`, "--parent", parent);
const logText = () => readFileSync(`${work}/.werk/log.jsonl`, "utf8");
let server: Server | undefined;
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
const T = 15000;
async function open(page: Page, id: string) {
  await page.goto(`${server?.base}/v/map/${id}`);
  await page.locator(`[data-view="card"][data-card="${id}"]`).waitFor({ timeout: T });
}
const hero = (page: Page) => page.locator('[data-part="hero"]');
const bg = (loc: ReturnType<Page["locator"]>) => loc.evaluate((e) => getComputedStyle(e).backgroundColor);
const isBlueish = (css: string) => {
  const m = css.match(/\d+(\.\d+)?/g)?.map(Number) ?? [];
  return m.length >= 3 && (m[2] as number) > (m[0] as number) + 10 && (m[2] as number) >= (m[1] as number);
};
const isRedish = (css: string) => {
  const m = css.match(/\d+(\.\d+)?/g)?.map(Number) ?? [];
  return m.length >= 3 && (m[0] as number) > (m[2] as number) + 5 && (m[0] as number) > (m[1] as number) + 5;
};
async function start() {
  server = await startServer(fakeEnv(`${scratch()}/none.json`));
  browser = await chromium.launch();
  return browser.newPage({ viewport: { width: 1200, height: 900 } });
}
const totalsText = async (page: Page) => (await page.locator('[data-part="count"]').allInnerTexts()).join(" / ");

await run(async () => {
  if (scenario === "30.1") {
    card("legacy", "Legacy importer");
    const homeBefore = ok("show", "what");
    ghost("batch", "Batch retry", "legacy");
    check(ok("show", "what").includes("rollup: 1 card"), `rollup of what: ${ok("show", "what")}`);
    check(homeBefore.includes("rollup: 1 card"), "setup");
    const page = await start();
    await open(page, "what");
    const totalsHome = await totalsText(page);
    check(/1 card/.test(totalsHome) && !/2 cards/.test(totalsHome), `home totals count the ghost: ${totalsHome}`);
    await open(page, "legacy");
    const tile = page.locator('[data-part="sub-cards"] a.tile', { hasText: "Batch retry" });
    check((await tile.count()) === 1, "the ghost is not drawn under Legacy importer");
    check((await tile.getAttribute("data-ghost")) !== null, "the tile has no ghost mark");
    check(isBlueish(await bg(tile)), `the tile is not blue: ${await bg(tile)}`);
    check(/0 below/.test(await tile.innerText()), "the tile counts below it");
    check(/1 proposed/.test(await page.locator('[data-part="sub-cards"] h2').innerText()), "no proposed note");
    // The ghost's own card shows the accept ✓ and no ✕.
    await open(page, "batch");
    check((await hero(page).getAttribute("data-ghost")) !== null && isBlueish(await bg(hero(page))), "the card is not blue");
    check((await page.locator('[data-action="accept"]').count()) === 1 && (await page.locator('[data-action="accept"]').innerText()) === "✓", "no ✓");
    check((await page.locator('[data-action="remove"]').count()) === 0, "a ✕ is shown");
    check(!/\d+ below|counts/.test(await page.locator('[data-part="counts"]').innerText().catch(() => "")), "the ghost shows counts");
  } else if (scenario === "30.2") {
    card("legacy", "Legacy importer");
    ghost("batch", "Batch retry", "legacy");
    const page = await start();
    await open(page, "batch");
    const second = await browser?.newPage({ viewport: { width: 1200, height: 900 } }) as Page;
    await open(second, "legacy");
    check((await second.locator('a.tile[data-ghost]', { hasText: "Batch retry" }).count()) === 1, "the second page does not show the ghost");
    await page.evaluate(() => { (window as unknown as { __kept: number }).__kept = 1; });
    await page.locator('[data-action="accept"]').click();
    await page.locator('[data-action="remove"]').waitFor({ timeout: T });
    check((await hero(page).getAttribute("data-ghost")) === null, "the card is still drawn as a ghost");
    check((await page.locator('[data-action="accept"]').count()) === 0, "the ✓ stays");
    check(!isBlueish(await bg(hero(page))), `the hero is blue: ${await bg(hero(page))}`);
    check((await page.locator('[data-part="parent"]').innerText()).includes("Legacy importer"), "not under Legacy importer");
    check((await page.evaluate(() => (window as unknown as { __kept?: number }).__kept)) === 1, "the page was reloaded");
    check(!/status: proposed/.test(ok("show", "batch")), "the map still holds a ghost");
    await until(async () => (await second.locator('a.tile[data-ghost]', { hasText: "Batch retry" }).count()) === 0, "the second page to show the real card");
    check((await second.locator('a.tile', { hasText: "Batch retry" }).count()) === 1, "the real card is not under Legacy importer on the second page");
  } else if (scenario === "30.3") {
    card("legacy", "Legacy importer", "what", "First paragraph here.\n\nSecond paragraph goes.");
    card("old", "Old exporter");
    ok("propose", "legacy", "--ops", JSON.stringify([
      { tag: "elaborated", old: "First paragraph here.", new: "First paragraph here, with more detail." },
      { tag: "removed", old: "Second paragraph goes." },
    ]));
    ok("remove", "old", "--actor", "agent");
    check(/pending removal/.test(ok("show", "old")), `no pending removal: ${ok("show", "old")}`);
    const page = await start();
    await open(page, "legacy");
    const body = page.locator('[data-part="body"]');
    const ins = body.locator("ins[data-change]");
    const del = body.locator("del[data-change]");
    check((await ins.count()) >= 1 && (await del.count()) >= 1, `diff marks in the card: ${await body.innerHTML()}`);
    check((await ins.allInnerTexts()).join(" ").includes("with more detail"), `added words: ${await ins.allInnerTexts()}`);
    check((await del.allInnerTexts()).join(" ").includes("Second paragraph goes."), `removed paragraph: ${await del.allInnerTexts()}`);
    check(isBlueish(await bg(ins.first())), `changed words are not blue: ${await bg(ins.first())}`);
    check(isRedish(await del.first().evaluate((e) => getComputedStyle(e).color)), "the removed paragraph is not red");
    check((await page.locator('[data-view="card"]').count()) === 1, "more than one card");
    await open(page, "old");
    check((await hero(page).getAttribute("data-pending")) === "removal", "Old exporter is not marked as a removal");
    const heroBg = await bg(hero(page));
    check(isRedish(heroBg), `Old exporter is not red: ${heroBg}`);
    check((await page.locator('[data-action="accept"]').count()) === 1, "no ✓ on Old exporter");
    await page.locator('[data-action="accept"]').click();
    await until(() => werkRunShow("old").code !== 0, "Old exporter to leave the map");
    check(ok("show", "legacy").includes("[-Second paragraph goes.-]") || /pending change/.test(ok("show", "legacy")), `Legacy importer lost its pending change: ${ok("show", "legacy")}`);
    await open(page, "legacy");
    check((await page.locator('[data-part="body"] del[data-change]').count()) >= 1, "the change is gone from the page");
  } else if (scenario === "30.4") {
    card("goals", "Goals");
    card("plan-a", "Plan A", "goals");
    card("step-1", "Step 1", "plan-a");
    card("step-2", "Step 2", "plan-a");
    const page = await start();
    await open(page, "plan-a");
    await page.evaluate(() => { (window as unknown as { __kept: number }).__kept = 1; });
    await page.locator('[data-action="remove"]').click();
    const dialog = page.locator('[data-part="confirm"]');
    await dialog.waitFor({ timeout: T });
    const sub = dialog.locator('[data-answer="subtree"]');
    const only = dialog.locator('[data-answer="only"]');
    const cancel = dialog.locator('[data-answer="cancel"]');
    check((await dialog.locator("button").count()) === 3, `answers: ${await dialog.locator("button").allInnerTexts()}`);
    check(/whole subtree/.test(await sub.innerText()) && /\(3 cards\)/.test(await sub.innerText()), `subtree answer: ${await sub.innerText()}`);
    check(/only the card/.test(await only.innerText()) && /move 2 children up to Goals/.test(await only.innerText()), `only answer: ${await only.innerText()}`);
    check(/cancel/i.test(await cancel.innerText()), "cancel answer");
    await only.click();
    await until(() => werkRunShow("plan-a").code !== 0, "Plan A to leave the map");
    for (const id of ["step-1", "step-2"]) check(/under: #goals/.test(ok("show", id)), `${id} is not under Goals: ${ok("show", id)}`);
    await page.locator('[data-view="card"][data-card="goals"]').waitFor({ timeout: T }).catch(() => {});
    if ((await page.locator('[data-view="card"][data-card="goals"]').count()) === 0) await page.goto(`${server?.base}/v/map/goals`);
    else check((await page.evaluate(() => (window as unknown as { __kept?: number }).__kept)) === 1, "the page was reloaded");
    const tiles = await page.locator('[data-part="sub-cards"] a.tile [data-part="tile-title"]').allInnerTexts();
    check(JSON.stringify(tiles.sort()) === JSON.stringify(["Step 1", "Step 2"]), `tiles under Goals: ${tiles}`);
  } else if (scenario === "30.5") {
    card("plan-a", "Plan A");
    ghost("batch", "Batch retry", "what");
    await start();
    const base = (server as Server).base;
    const before = logText();
    const a = await post(base, undefined, "/api/accept/batch", {});
    const r = await post(base, undefined, "/api/remove/plan-a", {});
    check(a.status === 403 && r.status === 403, `statuses: ${a.status} ${r.status}`);
    const wrong = await post(base, "wrong-token", "/api/accept/batch", {});
    check(wrong.status === 403, `a wrong token: ${wrong.status}`);
    check(logText() === before, "the log changed");
    const page = (browser as NonNullable<typeof browser>).newPage ? await (browser as NonNullable<typeof browser>).newPage() : undefined;
    await page?.goto(`${base}/v/map/batch`);
    await page?.locator('[data-view="card"]').waitFor({ timeout: T });
    check((await page?.locator('[data-part="hero"][data-ghost]').count()) === 1, "Batch retry is not a ghost on the page");
    await page?.goto(`${base}/v/map/plan-a`);
    await page?.locator('[data-view="card"]').waitFor({ timeout: T });
    check((await page?.locator('[data-part="hero"][data-ghost]').count()) === 0 && (await page?.locator('[data-action="remove"]').count()) === 1, "Plan A is not a real card on the page");
    check(await tokenOf(base) !== "", "setup: the page has a token");
  } else throw new Error(`unknown scenario ${scenario}`);
}, async () => {
  await browser?.close();
  await server?.stop();
});

function werkRunShow(id: string) {
  return werkRun(undefined, work, "show", id);
}
