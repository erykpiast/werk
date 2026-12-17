// v0/28 browser steps: a real server on a copy of the base project, built with the command line, and Playwright.
import { delimiter } from "node:path";
import { chromium, type Page } from "@playwright/test";

const root = process.env.WERK_ROOT as string;
const scenario = process.argv[2] as string;
const here = `${root}/.werk-heldout`;
const main = `${root}/server/cli/main.ts`;
const env = {
  ...process.env,
  PATH: [`${here}/t25-bin`, ...(process.env.PATH ?? "").split(delimiter)].join(delimiter),
  WERK_T25_SCENARIO: "plain",
};

function werk(...args: string[]): string {
  const r = Bun.spawnSync([process.execPath, main, ...args], { cwd: process.cwd(), env });
  const out = `${r.stdout}${r.stderr}`;
  if (r.exitCode !== 0) throw new Error(`werk ${args.join(" ")} failed: ${out}`);
  return out;
}
function card(id: string, title: string, parent = "what", extra: string[] = []) {
  werk("add", id, "--title", title, "--why", `Why of ${id}.`, "--parent", parent, ...extra);
  werk("accept", id, "--actor", "you");
}
function decide(id: string, who = "me", kills = true) {
  werk("who", id, who);
  werk("add", `${id}:opt0`, "--kind", "option", "--title", `Other way of ${id}`, "--why_not", "Weighed and lost.");
  werk("link", `${id}:opt0`, id, "--type", "alternative_to");
  werk("accept", `${id}:opt0`, "--actor", "you");
  if (kills) werk("kill", id, "--form", "manual", "--text", "a test");
  werk("status", id, "decided");
}

async function freePort(): Promise<number> {
  const s = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  const p = s.port;
  s.stop(true);
  return p;
}
let server: ReturnType<typeof Bun.spawn> | undefined;
async function startServer(port: number): Promise<void> {
  server = Bun.spawn([process.execPath, main, "serve", "--dev", "--port", String(port)], {
    stdout: "pipe",
    stderr: "pipe",
    env,
  });
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/api/status`)).ok) return;
    } catch {}
    await Bun.sleep(100);
  }
  throw new Error("the server did not start");
}
function check(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`FAIL: ${msg}`);
}
const T = 10000;
const norm = (s: string) => s.replace(/\s+/g, " ").trim();

async function open(page: Page, base: string, id: string) {
  await page.goto(`${base}/map/${id}`);
  await page.locator(`[data-view="card"][data-card="${id}"]`).waitFor({ timeout: T });
}
const hero = (page: Page) => page.locator('[data-part="hero"]');
const tags = async (page: Page) =>
  (await hero(page).locator('[data-part="tags"] > *').allInnerTexts()).map((t) => t.trim());
const style = (page: Page) =>
  hero(page).evaluate((e) => {
    const s = getComputedStyle(e);
    return { bg: s.backgroundColor, img: s.backgroundImage, edge: s.borderLeftColor, edgeWidth: s.borderLeftWidth };
  });
const channels = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number);

// Build the map for the scenario before the server starts.
if (scenario === "28.1") {
  card("basis", "Basis");
  decide("basis");
  card("invoice", "Invoice shows the seat count");
  werk("link", "invoice", "basis", "--type", "depends_on", "--why", "invoice takes the seats from basis");
  decide("invoice");
  card("plain", "A plain decided card");
  decide("plain");
  werk("reopen", "basis", "--reason", "invalidated", "--why", "the basis is open again");
} else if (scenario === "28.2") {
  for (const id of ["p", "m", "q", "plainopen"]) card(id, `Card ${id}`);
  card("plaindec", "A plain decided card");
  for (const id of ["p", "m", "q", "plaindec"]) decide(id);
  werk("link", "m", "p", "--type", "depends_on", "--why", "m takes from p");
  werk("link", "q", "m", "--type", "depends_on", "--why", "q takes from m");
  werk("reopen", "p", "--reason", "postponed", "--why", "later");
} else if (scenario === "28.3") {
  card("parent", "A decided card with sub-cards");
  werk("kill", "parent", "--form", "no-metric", "--reason", "cheap", "--text", "recheck in spring", "--review-date", "2030-01-01");
  werk("kill", "parent", "--form", "metric", "--source", "billing", "--metric", "seat errors", "--threshold", "above 3", "--window", "7 days", "--min-sample", "50");
  decide("parent", "me", false);
  card("s1", "First sub", "parent");
  card("s2", "Second sub", "parent");
  card("s3", "Third sub", "parent");
  werk("add", "s4", "--title", "Fourth sub", "--why", "Why of s4.", "--parent", "parent");
  card("g1", "Grand one", "s2");
  card("g2", "Grand two", "s2");
  werk("who", "s1", "me");
  werk("who", "s2", "you");
  werk("who", "s3", "me");
  werk("add", "s1:src", "--kind", "source", "--title", "A source", "--why", "evidence", "--url", "https://example.com");
  werk("accept", "s1:src", "--actor", "you");
  werk("link", "s1", "s1:src", "--type", "supported_by", "--why", "evidence for s1");
  decide("s1");
  werk("status", "s3", "proto");
} else if (scenario === "28.4") {
  card("rich", "A rich card", "what", [
    "--body",
    "See [click me](javascript:alert(1)) and #what.\n\n```\nconst boxed = 1;\n```\n",
  ]);
  // The root card "what" is decided from the start and holds no kill criterion.
  card("opennokill", "Open with no criterion");
}

const port = await freePort();
const base = `http://127.0.0.1:${port}`;
const browser = await chromium.launch();
let failure: unknown;
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  await startServer(port);

  if (scenario === "28.1") {
    await open(page, base, "plain");
    const ref = await style(page);
    await open(page, base, "invoice");
    const t = await tags(page);
    check(t.length >= 4, `tags: ${t}`);
    check(t[0] === "invoice", `id first: ${t}`);
    check(t[1] === "card", `kind second: ${t}`);
    check(t[2] === "decided", `status third: ${t}`);
    check(t.includes("stale"), `the word stale: ${t}`);
    check(!t.includes("paused") && !t.includes("postponed"), `no other mark: ${t}`);
    const s = await style(page);
    const [r, g, b] = channels(s.bg);
    check(r !== undefined && g !== undefined && b !== undefined && r > g + 5 && r > b + 5, `red tint: ${s.bg}`);
    check(s.bg !== ref.bg, `tint differs from a plain card: ${s.bg} vs ${ref.bg}`);
    check(s.edge === ref.edge, `edge keeps the decided colour: ${s.edge} vs ${ref.edge}`);
    check(s.edge !== "rgba(0, 0, 0, 0)" && s.edgeWidth !== "0px", `edge drawn: ${s.edge} ${s.edgeWidth}`);
    const [er, eg, eb] = channels(s.edge);
    check(eg !== undefined && er !== undefined && eb !== undefined && eg > er && eg > eb, `edge is green: ${s.edge}`);
  } else if (scenario === "28.2") {
    await open(page, base, "plaindec");
    const dec = await style(page);
    await open(page, base, "plainopen");
    const opn = await style(page);
    check(dec.edge !== opn.edge, "reference edges differ");
    await open(page, base, "p");
    let t = await tags(page);
    check(t.includes("postponed"), `P tags: ${t}`);
    let s = await style(page);
    check(s.img.includes("repeating-linear-gradient") || s.img.includes("gradient"), `P stripes: ${s.img}`);
    check(s.edge === opn.edge, `P edge keeps its status colour (open): ${s.edge} vs ${opn.edge}`);
    const status = (await hero(page).locator('[data-tag="status"]').innerText()).trim();
    const tagP = hero(page).locator('[data-tag="postponed"]');
    await tagP.hover();
    let title = (await tagP.getAttribute("title")) ?? "";
    check(/wait/i.test(title) && /still holds/i.test(title), `P tag hover text: '${title}' (status ${status})`);
    await open(page, base, "q");
    t = await tags(page);
    check(t.includes("paused"), `Q tags: ${t}`);
    check(!t.includes("postponed"), `Q is not postponed: ${t}`);
    check((await hero(page).locator('[data-tag="status"]').innerText()).trim() === "decided", "Q stays decided");
    s = await style(page);
    check(s.img.includes("gradient"), `Q stripes: ${s.img}`);
    check(s.edge === dec.edge, `Q edge keeps the decided colour: ${s.edge} vs ${dec.edge}`);
    const tagQ = hero(page).locator('[data-tag="paused"]');
    await tagQ.hover();
    title = (await tagQ.getAttribute("title")) ?? "";
    check(/wait/i.test(title) && /still holds/i.test(title), `Q tag hover text: '${title}'`);
    // the mid card is paused as well, and a plain card has no stripes
    await open(page, base, "plaindec");
    check((await style(page)).img === "none", "a plain card has no stripes");
  } else if (scenario === "28.3") {
    await open(page, base, "parent");
    const sib = await hero(page).evaluate((e) => e.nextElementSibling?.getAttribute("data-part"));
    check(sib === "kill", `kill rows right after the hero: ${sib}`);
    const rows = page.locator('[data-part="kill"] [data-part="kill-row"]');
    check((await rows.count()) === 2, `two kill rows: ${await rows.count()}`);
    const line2 = async (i: number) => norm(await rows.nth(i).locator('[data-line="2"]').innerText());
    const l0 = await line2(0);
    const l1 = await line2(1);
    check(l0.includes("recheck in spring") && l0.includes("2030-01-01"), `row 1 words: ${l0}`);
    check(l1.includes("seat errors") && l1.includes("above 3") && l1.includes("billing"), `row 2 words: ${l1}`);
    const chips = await rows.locator('[data-part="state-chip"]').allInnerTexts();
    check(chips.length === 2 && chips[0] === chips[1] && chips[0].trim() !== "", `chips: ${chips}`);
    const chipColours = await rows
      .locator('[data-part="state-chip"]')
      .evaluateAll((els) => els.map((e) => getComputedStyle(e).color + getComputedStyle(e).backgroundColor));
    check(chipColours[0] === chipColours[1], `same neutral look: ${chipColours}`);
    const cr = channels(chipColours[0] as string);
    check(!(cr[0]! > 150 && cr[1]! < 100), `not red: ${chipColours[0]}`);
    const heading = norm(await page.locator('[data-part="sub-cards"] h2').innerText());
    check(/sub-cards/i.test(heading) && /\b4\b/.test(heading) && /1 proposed/.test(heading), `heading: ${heading}`);
    const tiles = page.locator('[data-part="sub-cards"] a.tile');
    const ids = await tiles.locator('[data-part="id"]').allInnerTexts();
    check(ids.join(",") === "s1,s2,s3,s4", `tile order: ${ids}`);
    check(((await tiles.nth(3).getAttribute("data-ghost")) ?? null) !== null, "the proposed tile is last and a ghost");
    check((await tiles.locator("a").count()) === 0, "no link inside a tile");
    const t0 = norm(await tiles.nth(0).innerText());
    check(t0.includes("First sub") && t0.includes("Why of s1.") && t0.includes("s1"), `tile 1: ${t0}`);
    check(/0 below/.test(t0) && /1 evidence/.test(t0) && /I decide/.test(t0), `tile 1 meta: ${t0}`);
    const t1 = norm(await tiles.nth(1).innerText());
    check(/2 below/.test(t1) && /0 evidence/.test(t1) && /you decide/.test(t1), `tile 2 meta: ${t1}`);
    const parts = (await hero(page).locator('[data-part="count"] > span').allInnerTexts()).map(norm);
    const count = parts.join(" | ");
    check(parts[0] === "this card and everything below it", `count scope first: ${count}`);
    check(parts[1] === "5 cards", `total after the scope: ${count}`);
    const rest = parts.slice(2).join(" | ");
    for (const w of ["3 open", "1 proto", "1 decided"]) check(rest.includes(w), `count has ${w}: ${count}`);
    check(parts.slice(1).every((p) => !/^0\s/.test(p)) && !/(^|\s)0\s/.test(` ${count}`), `no zero shown: ${count}`);
    // click anywhere on a tile
    const box = (await tiles.nth(1).boundingBox()) as { width: number; height: number };
    await tiles.nth(1).click({ position: { x: box.width - 14, y: box.height - 14 } });
    await page.waitForURL(/\/map\/s2$/, { timeout: T });
    await page.locator('[data-view="card"][data-card="s2"]').waitFor({ timeout: T });
  } else if (scenario === "28.4") {
    await open(page, base, "rich");
    await page.evaluate(() => {
      (window as unknown as { marker: string }).marker = "same-document";
    });
    const body = page.locator('[data-part="hero"] [data-part="body"]');
    const text = await body.innerText();
    check(text.includes("[click me](javascript:alert(1))"), `javascript link as plain text: ${text}`);
    check((await page.locator('a[href^="javascript:" i]').count()) === 0, "no javascript: anchor");
    check((await body.locator("a", { hasText: "click me" }).count()) === 0, "not clickable");
    const box = body.locator(".code-box, pre").first();
    check((await box.count()) === 1 && (await box.innerText()).includes("const boxed = 1;"), "code block");
    check(await box.isVisible(), "code box visible");
    const ref = body.locator("a", { hasText: "#what" });
    check((await ref.count()) === 1, "#what is a link");
    await ref.click();
    await page.waitForURL(/\/map\/what$/, { timeout: T });
    await page.locator('[data-view="card"][data-card="what"]').waitFor({ timeout: T });
    check((await page.evaluate(() => (window as unknown as { marker?: string }).marker)) === "same-document", "same page, no load");
    await open(page, base, "what");
    check((await hero(page).locator('[data-tag="status"]').innerText()).trim() === "decided", "decided card");
    const kill = page.locator('[data-part="kill"]');
    check((await kill.locator('[data-mark="unchallenged"]').count()) >= 1, `unchallenged ring: ${await kill.innerHTML()}`);
    check(/nothing marks when to revisit/i.test(await kill.innerText()), `says nothing marks: ${await kill.innerText()}`);
    await open(page, base, "opennokill");
    check((await page.locator('[data-part="kill-row"]').count()) === 1, "one row");
    check((await page.locator('[data-part="kill-row"][data-dashed]').count()) === 1, "one dashed suggested row");
    const dashed = await page.locator('[data-part="kill-row"]').evaluate((e) => getComputedStyle(e).borderStyle);
    check(dashed.includes("dashed"), `dashed style: ${dashed}`);
    check(/no kill criterion/i.test(await page.locator('[data-part="kill-row"]').innerText()), "the row says no kill criterion is recorded");
    const urlBefore = page.url();
    const htmlBefore = await page.locator('[data-view="card"]').innerHTML();
    await page.locator('[data-part="kill-row"]').click();
    await page.waitForTimeout(300);
    check(page.url() === urlBefore, `click changed the address: ${page.url()}`);
    check((await page.locator('[data-view="card"]').innerHTML()) === htmlBefore, "click changed the page");
  } else throw new Error(`unknown scenario ${scenario}`);
  console.log(`ok ${scenario}`);
} catch (e) {
  failure = e;
} finally {
  await browser.close();
  server?.kill();
}
if (failure) {
  console.log(String((failure as Error).stack ?? failure));
  process.exit(1);
}
process.exit(0);
