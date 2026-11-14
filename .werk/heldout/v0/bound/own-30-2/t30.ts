// v0/30 steps: ghosts, proposals and removals drawn in the card, and the page writes. The command line and
// a real server run on a copy of the base project; a browser drives the page.
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Page } from "@playwright/test";

const root = process.env.WERK_ROOT as string;
const scenario = process.argv[2] as string;
const main = `${root}/server/cli/main.ts`;
const scratch = mkdtempSync(join(tmpdir(), "werk-t30-"));
const env = { ...process.env };

function run(...args: string[]) {
  const r = Bun.spawnSync([process.execPath, main, ...args], { cwd: process.cwd(), env });
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
}
function werk(...args: string[]): string {
  const r = run(...args);
  if (r.code !== 0) throw new Error(`werk ${args.join(" ")} failed: ${r.out}${r.err}`);
  return r.out;
}
function check(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`FAIL: ${msg}`);
}
const BODY = "Body of it.";
/** A ghost, as the command line proposes it. */
function ghost(id: string, title: string, parent: string, body = BODY) {
  werk("add", id, "--title", title, "--why", `Why of ${id}.`, "--body", body, "--parent", parent);
}
function card(id: string, title: string, parent = "what", body = BODY) {
  ghost(id, title, parent, body);
  werk("accept", id, "--actor", "you");
}
const logText = () => readFileSync(join(process.cwd(), ".werk", "log.jsonl"), "utf8");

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
const T = 10000;
async function open(page: Page, base: string, id: string) {
  await page.goto(`${base}/v/map/${id}`);
  await page.locator(`[data-view="card"][data-card="${id}"]`).waitFor({ timeout: T });
}
const mark = (page: Page) =>
  page.evaluate(() => {
    (window as unknown as { marker: string }).marker = "same-document";
  });
const marked = (page: Page) =>
  page.evaluate(() => (window as unknown as { marker?: string }).marker);
const css = (page: Page, sel: string, prop: string) =>
  page.locator(sel).first().evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);

let failure: unknown;
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
try {
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const view = { width: 1200, height: 900 };
  if (scenario === "30.1") {
    card("legacy", "Legacy importer");
    ghost("batch", "Batch retry", "legacy");
    browser = await chromium.launch();
    const page = await browser.newPage({ viewport: view });
    await startServer(port);
    await open(page, base, "legacy");
    const tile = page.locator('[data-part="sub-cards"] a.tile', { hasText: "Batch retry" });
    await tile.waitFor({ timeout: T });
    check((await tile.getAttribute("data-ghost")) !== null, "the tile has no ghost mark");
    const bg = await tile.evaluate((el) => getComputedStyle(el).backgroundColor);
    check(bg === "rgb(239, 246, 255)", `the tile is not blue: ${bg}`);
    const edge = await tile.evaluate((el) => getComputedStyle(el).borderTopColor);
    check(edge === "rgb(37, 99, 235)", `the tile edge is not blue: ${edge}`);
    check((await page.locator('[data-part="sub-cards"] h2').innerText()).includes("1 proposed"), "no proposed note");
    // The totals: a ghost counts in no total, so the parent shows no count line and "what" counts one card.
    check((await page.locator('[data-part="hero"] [data-part="count"]').count()) === 0, "the parent counts the ghost");
    await open(page, base, "what");
    const line = await page.locator('[data-part="hero"] [data-part="count"]').innerText();
    check(line.includes("1 card") && !line.includes("2 cards"), `what counts the ghost: ${line}`);
    check(!/proposed|ghost/i.test(line), `count line: ${line}`);
    // The ghost's own card: a ✓ and no ✕, in the blue look.
    await open(page, base, "legacy");
    await tile.click();
    const hero = page.locator('[data-part="hero"]');
    await hero.locator('[data-action="accept"]').waitFor({ timeout: T });
    check((await hero.getAttribute("data-ghost")) !== null, "the ghost's card has no ghost mark");
    check((await hero.locator('[data-action="accept"]').innerText()).trim() === "✓", "no ✓");
    check((await hero.locator('[data-action="remove"]').count()) === 0, "a ✕ is shown on a ghost");
    check((await css(page, '[data-part="hero"]', "background-color")) === "rgb(239, 246, 255)", "hero not blue");
  } else if (scenario === "30.2") {
    card("legacy", "Legacy importer");
    ghost("batch", "Batch retry", "legacy");
    browser = await chromium.launch();
    const page = await browser.newPage({ viewport: view });
    const second = await browser.newPage({ viewport: view });
    await startServer(port);
    await open(second, base, "legacy");
    await mark(second);
    const tile2 = second.locator('[data-part="sub-cards"] a.tile', { hasText: "Batch retry" });
    await tile2.waitFor({ timeout: T });
    check((await tile2.getAttribute("data-ghost")) !== null, "second page: not a ghost at first");
    await open(page, base, "batch");
    await mark(page);
    const hero = page.locator('[data-part="hero"]');
    check((await hero.getAttribute("data-ghost")) !== null, "first page: not a ghost at first");
    await hero.locator('[data-action="accept"]').click();
    await page.waitForFunction(
      () => document.querySelector('[data-part="hero"]')?.hasAttribute("data-ghost") === false,
      undefined,
      { timeout: T },
    );
    await hero.locator('[data-action="remove"]').waitFor({ timeout: T });
    check((await hero.locator('[data-action="accept"]').count()) === 0, "the ✓ stays on a real card");
    check((await css(page, '[data-part="hero"]', "background-color")) !== "rgb(239, 246, 255)", "still blue");
    check((await marked(page)) === "same-document", "the first page was reloaded");
    check(werk("show", "batch").includes("Batch retry"), "show batch");
    check(!/ghost|proposed/i.test(werk("show", "batch").split("\n").slice(0, 3).join(" ")), "show says ghost");
    await second.waitForFunction(
      () => {
        const t = [...document.querySelectorAll('[data-part="sub-cards"] a.tile')].find((a) =>
          a.textContent?.includes("Batch retry"),
        );
        return t !== undefined && !t.hasAttribute("data-ghost");
      },
      undefined,
      { timeout: T },
    );
    check((await marked(second)) === "same-document", "the second page was reloaded");
    // The real card sits under its parent in the tree of the first page too.
    await page.locator('[data-part="crumbs"] a, [data-part="parent"] a').first().waitFor({ timeout: T });
  } else if (scenario === "30.3") {
    card("legacy", "Legacy importer", "what", "First paragraph.\n\nSecond paragraph.");
    card("exporter", "Old exporter");
    werk(
      "propose",
      "legacy",
      "--ops",
      JSON.stringify([
        { tag: "elaborated", old: "First paragraph.", new: "First paragraph, made longer." },
        { tag: "removed", old: "Second paragraph." },
      ]),
    );
    const rm = werk("remove", "exporter");
    check(rm.includes("removal is proposed"), `removal not staged: ${rm}`);
    browser = await chromium.launch();
    const page = await browser.newPage({ viewport: view });
    await startServer(port);
    await open(page, base, "legacy");
    const hero = page.locator('[data-part="hero"]');
    check((await hero.getAttribute("data-pending")) === "edit", "no pending edit on legacy");
    const added = await hero.locator('[data-block="elaborated"] ins').innerText();
    check(added.includes("made longer"), `elaboration not shown: ${added}`);
    const insColor = await hero.locator('[data-block="elaborated"] ins').evaluate((el) => getComputedStyle(el).backgroundColor);
    check(insColor === "rgb(191, 219, 254)", `changed words not blue: ${insColor}`);
    const del = hero.locator('[data-block="removed"] del');
    check((await del.innerText()).includes("Second paragraph."), "removed paragraph not shown");
    const delColor = await del.evaluate((el) => getComputedStyle(el).color);
    check(delColor === "rgb(185, 28, 28)", `removed paragraph not red: ${delColor}`);
    // Old exporter, drawn in red with a ✓.
    await open(page, base, "what");
    const tile = page.locator('a.tile', { hasText: "Old exporter" });
    await tile.waitFor({ timeout: T });
    check((await tile.getAttribute("data-pending")) === "removal", "tile: no pending removal");
    const bg = await tile.evaluate((el) => getComputedStyle(el).backgroundColor);
    check(bg === "rgb(254, 242, 242)", `tile not red: ${bg}`);
    await tile.click();
    await page.locator('[data-view="card"][data-card="exporter"]').waitFor({ timeout: T });
    const h2 = page.locator('[data-part="hero"]');
    check((await h2.getAttribute("data-pending")) === "removal", "hero: no pending removal");
    check((await css(page, '[data-part="hero"]', "background-color")) === "rgb(254, 242, 242)", "hero not red");
    const ok = h2.locator('[data-action="accept"]');
    check((await ok.innerText()).trim() === "✓", "no ✓ on the removal");
    await mark(page);
    await ok.click();
    await page.waitForFunction(() => location.pathname.endsWith("/v/map/what"), undefined, { timeout: T });
    await page.locator('[data-view="card"][data-card="what"]').waitFor({ timeout: T });
    check((await page.locator('a.tile', { hasText: "Old exporter" }).count()) === 0, "exporter still drawn");
    check((await page.locator('a.tile', { hasText: "Legacy importer" }).count()) === 1, "legacy left the page");
    const gone = run("show", "exporter");
    check(gone.code !== 0 || !gone.out.includes("Old exporter"), `exporter still in map: ${gone.out}`);
    const still = werk("show", "legacy");
    check(still.includes("Legacy importer"), "legacy left the map");
    check(still.includes("made longer") && still.includes("Second paragraph."), `legacy lost its change: ${still}`);
    await open(page, base, "legacy");
    check((await page.locator('[data-part="hero"]').getAttribute("data-pending")) === "edit", "change not pending");
  } else if (scenario === "30.4") {
    card("goals", "Goals");
    card("plan", "Plan A", "goals");
    card("step1", "Step 1", "plan");
    card("step2", "Step 2", "plan");
    browser = await chromium.launch();
    const page = await browser.newPage({ viewport: view });
    await startServer(port);
    await open(page, base, "plan");
    await mark(page);
    await page.locator('[data-part="hero"] [data-action="remove"]').click();
    const subtree = page.locator('[data-part="confirm"] [data-answer="subtree"]');
    await subtree.waitFor({ timeout: T });
    const st = await subtree.innerText();
    check(/whole subtree/.test(st) && /\b3 cards\b/.test(st), `subtree answer: ${st}`);
    const only = page.locator('[data-part="confirm"] [data-answer="only"]');
    const ot = await only.innerText();
    check(/only the card/i.test(ot) && /2 children/.test(ot) && ot.includes("Goals"), `only answer: ${ot}`);
    check((await page.locator('[data-part="confirm"] [data-answer="cancel"]').count()) === 1, "no cancel");
    check((await page.locator('[data-part="hero"] [data-part="confirm"]').count()) === 1, "confirm not inside the card");
    await only.click();
    await page.waitForFunction(() => location.pathname.endsWith("/v/map/goals"), undefined, { timeout: T });
    await page.locator('[data-view="card"][data-card="goals"]').waitFor({ timeout: T });
    for (const t of ["Step 1", "Step 2"]) {
      check((await page.locator('[data-part="sub-cards"] a.tile', { hasText: t }).count()) === 1, `${t} not under Goals`);
    }
    check((await page.locator("a.tile", { hasText: "Plan A" }).count()) === 0, "Plan A still drawn");
    check((await marked(page)) === "same-document", "the page was reloaded");
    const s = werk("show", "step1");
    check(s.includes("Step 1"), "step1 gone from the map");
  } else if (scenario === "30.5") {
    card("plan", "Plan A");
    ghost("batch", "Batch retry", "what");
    browser = await chromium.launch();
    const page = await browser.newPage({ viewport: view });
    await startServer(port);
    await open(page, base, "what");
    const before = logText();
    const a = await fetch(`${base}/api/accept/batch`, { method: "POST" });
    const r = await fetch(`${base}/api/remove/plan`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reparent: false }),
    });
    check(a.status === 403, `accept without token: ${a.status}`);
    check(r.status === 403, `remove without token: ${r.status}`);
    check(logText() === before, "the log changed");
    await open(page, base, "what");
    const g = page.locator("a.tile", { hasText: "Batch retry" });
    const p = page.locator("a.tile", { hasText: "Plan A" });
    await g.waitFor({ timeout: T });
    check((await g.getAttribute("data-ghost")) !== null, "batch is not a ghost");
    check((await p.count()) === 1 && (await p.getAttribute("data-ghost")) === null, "plan is not real");
    check(logText() === before, "the log changed after the page read");
  } else throw new Error(`unknown scenario ${scenario}`);
  console.log(`ok ${scenario}`);
} catch (e) {
  failure = e;
} finally {
  await browser?.close();
  server?.kill();
}
if (failure) {
  console.log(String((failure as Error).stack ?? failure));
  process.exit(1);
}
process.exit(0);
