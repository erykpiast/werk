// v0/22 steps: breadcrumbs and the header search box, in a real browser on a copy of the base project.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Page } from "@playwright/test";

const root = process.env.WERK_ROOT as string;
const here = process.env.WERK_HERE as string;
const work = process.env.WERK_WORK as string;
const scenario = process.argv[2] as string;
const T = 15000;
const check = (cond: unknown, msg: string): void => {
  if (!cond) throw new Error(`FAIL: ${msg}`);
};
const cli = join(root, "core/program/src/cli.ts");
const sh = (args: string[]): string => {
  const r = Bun.spawnSync([process.execPath, cli, ...args], { cwd: work, env: process.env, stdout: "pipe", stderr: "pipe" });
  if (r.exitCode !== 0) throw new Error(`FAIL: werk ${args.join(" ")} exit ${r.exitCode}: ${r.stdout}${r.stderr}`);
  return r.stdout.toString();
};
const corePid = (): number | undefined => {
  try {
    const m = /"pid":(\d+)/.exec(readFileSync(join(work, ".werk", "core.json"), "utf8"));
    return m ? Number(m[1]) : undefined;
  } catch {
    return undefined;
  }
};
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const killCore = async (): Promise<void> => {
  const pid = corePid();
  if (pid === undefined) return;
  try {
    process.kill(pid, "SIGTERM");
  } catch {}
  for (let i = 0; i < 100 && alive(pid); i++) await Bun.sleep(100);
};
const real = (id: string, title: string, parent: string) => {
  sh(["add", id, "--title", title, "--why", `Why of ${id}.`, "--parent", parent]);
  sh(["accept", id, "--actor", "you"]);
};

const scratch = mkdtempSync(join(tmpdir(), "werk-v22-"));
const dist = join(scratch, "dist");
const b = Bun.spawnSync([join(root, "node_modules/.bin/vite"), "build", "--config", join(here, "u16_vite.config.ts")], {
  cwd: here,
  env: { ...process.env, WERK_HELDOUT_DIST: dist },
  stdout: "pipe",
  stderr: "pipe",
});
check(b.exitCode === 0, `client build failed: ${b.stdout}${b.stderr}`);

let server: ReturnType<typeof Bun.spawn> | undefined;
let url = "";
async function startServer(): Promise<void> {
  const proc = Bun.spawn([process.execPath, join(here, "v22_core.ts"), work, dist], { cwd: work, stdout: "pipe", stderr: "pipe", env: process.env });
  server = proc;
  let seen = "";
  url = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`FAIL: no server in 30 s: ${seen}`)), 30000);
    const pump = async (s: ReadableStream<Uint8Array>) => {
      for await (const chunk of s) {
        seen += new TextDecoder().decode(chunk);
        const m = /werk serving .+ at (http:\/\/\S+)/.exec(seen);
        if (m) {
          clearTimeout(timer);
          resolve(m[1] as string);
        }
      }
    };
    void pump(proc.stdout as ReadableStream<Uint8Array>);
    void pump(proc.stderr as ReadableStream<Uint8Array>);
  });
}
async function stopServer(): Promise<void> {
  server?.kill("SIGTERM");
  await Promise.race([server?.exited, Bun.sleep(5000)]);
  await killCore();
}

// Any colour syntax of the page turns into red, green and blue through one pixel of a canvas.
const rgbOf = (page: Page, css: string) =>
  page.evaluate((c) => {
    const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D;
    ctx.canvas.width = ctx.canvas.height = 1;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, 1, 1);
    ctx.fillStyle = c;
    ctx.fillRect(0, 0, 1, 1);
    const d = ctx.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2]] as number[];
  }, css);
const open = (page: Page, id?: string) => page.goto(`${url}/map${id ? `/${id}` : ""}`);
const path = (page: Page) => new URL(page.url()).pathname;
const weight = (loc: ReturnType<Page["locator"]>) => loc.evaluate((e) => Number(getComputedStyle(e).fontWeight) || (getComputedStyle(e).fontWeight === "bold" ? 700 : 400));
const paneWidth = (page: Page) => page.locator('[data-pane="left"]').evaluate((e) => e.getBoundingClientRect().width);
/** A deep chain under the first top card: four levels below Home, the last one titled as named. */
const deep = (leaf: string) => {
  real("lvl1", "Payment rules", "what");
  real("lvl2", "Retries", "lvl1");
  real("lvl3", "Delays", "lvl2");
  real("leaf", leaf, "lvl3");
};
// The crumbs of the line: the visible items in order, as texts.
const lineItems = (page: Page) => page.locator('[data-crumbs="line"] li:visible');
const lineTexts = async (page: Page) => (await lineItems(page).allInnerTexts()).map((t) => t.replace(/^\s*\/\s*/, "").trim());

let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
let failure: unknown;
try {
  await startServer();
  browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 1000, height: 800 } })).newPage();

  if (scenario === "22.1") {
    deep("Retry limits");
    await open(page, "leaf");
    const line = page.locator('[data-crumbs="line"]');
    await line.waitFor({ timeout: T });
    const w = await paneWidth(page);
    check(w < 700, `setup: the left pane is ${w} pixels wide`);
    // Header row 1 holds the line.
    check((await page.locator('[data-header-row="1"] [data-crumbs="line"]').count()) === 1, "the line is not in header row 1");
    const texts = await lineTexts(page);
    check(texts.length === 4, `the line shows ${texts.length} items: ${JSON.stringify(texts)}`);
    check(texts[0] === "Home", `first item: ${texts[0]}`);
    check(texts[1] === "…", `second item: ${texts[1]}`);
    check(texts[2] === "Delays", `the parent: ${texts[2]}`);
    check(texts[3] === "Retry limits", `the open card: ${texts[3]}`);
    check((await weight(lineItems(page).nth(3))) >= 600, "the open card is not bold");
    check((await weight(lineItems(page).nth(2))) < 600, "the parent is bold");
    const box = (await line.boundingBox()) as { x: number; y: number; width: number; height: number };
    check(box.height < 24, `the line is ${box.height} pixels high: it wraps`);
    const ys = await lineItems(page).evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
    check(new Set(ys).size === 1, `the items sit on more than one row: ${ys}`);
    // Hover: an overlay with the full path opens under the line.
    await page.mouse.move(box.x + 5, box.y + box.height / 2);
    const overlay = page.locator('[data-crumbs="overlay"]');
    await overlay.waitFor({ state: "visible", timeout: T });
    const full = (await overlay.innerText()).split("\n").map((t) => t.replace(/^\s*\/\s*/, "").trim()).filter(Boolean);
    check(full[0] === "Home" && full.slice(2).join("|") === "Payment rules|Retries|Delays|Retry limits", `the overlay path: ${JSON.stringify(full)}`);
    const ob = (await overlay.boundingBox()) as { x: number; y: number; width: number; height: number };
    check(ob.y >= box.y + box.height - 1 && ob.y <= box.y + box.height + 12, `the overlay is not just under the line: ${ob.y} vs ${box.y + box.height}`);
    // The line is still visible under the pointer.
    check(await line.isVisible(), "the line is hidden");
    const under = await page.evaluate(([x, y]) => document.elementFromPoint(x as number, y as number)?.closest('[data-crumbs="line"]') !== null, [box.x + 5, box.y + box.height / 2]);
    check(under, "the line is not under the pointer: something covers it");
    // The pointer moves into the overlay and clicks an ancestor segment.
    const target = overlay.getByRole("link", { name: "Retries" });
    const tb = (await target.boundingBox()) as { x: number; y: number; width: number; height: number };
    await page.mouse.move(tb.x + 2, tb.y + tb.height / 2, { steps: 8 });
    check(await overlay.isVisible(), "the overlay closed when the pointer entered it");
    await page.mouse.click(tb.x + 2, tb.y + tb.height / 2);
    await page.waitForURL((u) => u.pathname === "/map/lvl2", { timeout: T });
    check(path(page) === "/map/lvl2", `opened ${path(page)}`);
  } else if (scenario === "22.2") {
    deep("Retry limits");
    await page.setViewportSize({ width: 1400, height: 800 });
    await open(page, "leaf");
    await page.locator('[data-crumbs="line"]').waitFor({ timeout: T });
    const w = await paneWidth(page);
    check(w >= 700, `setup: the left pane is ${w} pixels wide`);
    const texts = await lineTexts(page);
    check(JSON.stringify([texts[0], texts[1], ...texts.slice(2)]) === JSON.stringify(["Home", "…", "Retries", "Delays", "Retry limits"]), `the line: ${JSON.stringify(texts)}`);
    const line = page.locator('[data-crumbs="line"]');
    const box = (await line.boundingBox()) as { height: number };
    check(box.height < 24, "the line wraps");
    check((await weight(lineItems(page).nth(4))) >= 600, "the last segment is not bold");
    check((await weight(lineItems(page).nth(3))) < 600, "the segment above is bold");
    await lineItems(page).nth(4).click();
    check(path(page) === "/map/leaf", `the open card changed: ${path(page)}`);
    check((await page.locator('[data-crumbs="line"] a', { hasText: "Retry limits" }).count()) === 0, "the open card is a link");
    await lineItems(page).nth(3).getByText("Delays").click();
    await page.waitForURL((u) => u.pathname === "/map/lvl3", { timeout: T });
    check(path(page) === "/map/lvl3", `opened ${path(page)}`);
  } else if (scenario === "22.3") {
    await page.setViewportSize({ width: 1000, height: 800 });
    const title = /^#what — (.*)$/m.exec(sh(["show", "what"]))?.[1] as string;
    check(title, "setup: no title of what");
    await open(page, "what");
    const line = page.locator('[data-crumbs="line"]');
    await line.waitFor({ timeout: T });
    const texts = await lineTexts(page);
    check(texts.length === 2 && texts[0] === "Home" && texts[1] === title, `the line: ${JSON.stringify(texts)} for "${title}"`);
    check((await weight(lineItems(page).nth(1))) >= 600, "the card title is not bold");
    const box = (await line.boundingBox()) as { x: number; y: number; width: number; height: number };
    await page.mouse.move(box.x + 5, box.y + box.height / 2);
    await page.mouse.move(box.x + 12, box.y + box.height / 2);
    check((await page.locator('[data-crumbs="overlay"]:visible').count()) === 0, "an overlay opened");
    check((await page.locator('[aria-label="Full path"]:visible').count()) === 0, "a full path opened");
  } else if (scenario === "22.4") {
    real("abc", "Alpha one", "what");
    real("abcd", "Alpha two", "what");
    real("xabc", "Alpha three", "what");
    await open(page, "what");
    const box = page.getByRole("combobox", { name: "Search the map" });
    await box.waitFor({ timeout: T });
    check((await page.locator('[data-header-row="2"] [data-header-side="right"]').getByRole("combobox").count()) === 1, "the search box is not on the right of header row 2");
    await box.fill("#abc");
    const rows = page.getByRole("option");
    await rows.nth(2).waitFor({ timeout: T });
    check((await rows.count()) === 3, `${await rows.count()} rows`);
    const ids = await rows.evaluateAll((els) => els.map((e) => e.getAttribute("data-result")));
    check(JSON.stringify(ids) === JSON.stringify(["abc", "abcd", "xabc"]), `the rows: ${JSON.stringify(ids)}`);
    const titles = ["Alpha one", "Alpha two", "Alpha three"];
    for (let i = 0; i < 3; i++) {
      const row = rows.nth(i);
      check((await row.locator("svg[data-dot]").count()) === 1, `row ${i} has no status dot`);
      check((await row.innerText()).includes(titles[i] as string), `row ${i} lacks its title: ${await row.innerText()}`);
      const label = row.getByText(ids[i] as string, { exact: true });
      check((await label.count()) === 1, `row ${i} has no id label`);
      const st = await label.evaluate((e) => {
        const s = getComputedStyle(e);
        const t = getComputedStyle(e.parentElement?.querySelector("span") as Element);
        return { size: parseFloat(s.fontSize), color: s.color, titleSize: parseFloat(t.fontSize) };
      });
      const [r = 0, g = 0, bl = 0] = await rgbOf(page, st.color);
      check(Math.abs(r - g) < 20 && Math.abs(g - bl) < 20 && r > 60 && r < 200, `the id label is not grey: ${st.color}`);
      check(st.size <= st.titleSize, `the id label is not small: ${st.size} vs ${st.titleSize}`);
    }
    await box.press("ArrowDown");
    await box.press("Enter");
    await page.waitForURL((u) => u.pathname === "/map/abcd", { timeout: T });
    check(path(page) === "/map/abcd", `opened ${path(page)}`);
    const box2 = page.getByRole("combobox", { name: "Search the map" });
    await box2.fill("#abc");
    await page.getByRole("option").first().waitFor({ timeout: T });
    await box2.press("Escape");
    check((await box2.inputValue()) === "", "the box is not empty");
    check((await page.getByRole("option").count()) === 0, "rows remain");
  } else if (scenario === "22.5") {
    real("inv", "Invoice rules", "what");
    sh(["add", "inv:opt0", "--kind", "option", "--title", "Invoice by mail", "--why_not", "Too slow."]);
    sh(["link", "inv:opt0", "inv", "--type", "alternative_to"]);
    sh(["accept", "inv:opt0", "--actor", "you"]);
    sh(["add", "invsrc", "--kind", "source", "--title", "Invoice standard", "--url", "http://example.com/standard", "--finding", "Invoices carry a number."]);
    sh(["accept", "invsrc", "--actor", "you"]);
    sh(["add", "ghosty", "--title", "Invoice ghost", "--why", "A ghost.", "--parent", "what"]);
    await open(page, "what");
    const box = page.getByRole("combobox", { name: "Search the map" });
    await box.waitFor({ timeout: T });
    await box.fill("invoice");
    const rows = page.getByRole("option");
    await rows.nth(2).waitFor({ timeout: T });
    const texts = await rows.allInnerTexts();
    check(texts.length === 3, `${texts.length} rows: ${JSON.stringify(texts)}`);
    const ids = await rows.evaluateAll((els) => els.map((e) => e.getAttribute("data-result")));
    check(JSON.stringify(ids) === JSON.stringify(["inv", "inv:opt0", "invsrc"]), `the rows: ${JSON.stringify(ids)}`);
    check(texts.every((t) => !t.includes("Invoice ghost")), "the ghost is listed");
    const dots = await rows.evaluateAll((els) => els.map((e) => e.querySelector("svg[data-dot]")?.getAttribute("data-dot")));
    check(JSON.stringify(dots.slice(1)) === JSON.stringify(["option", "source"]), `the dots: ${JSON.stringify(dots)}`);
    await rows.nth(2).click();
    await page.waitForURL((u) => u.pathname === "/map/invsrc", { timeout: T });
    check(path(page) === "/map/invsrc", `opened ${path(page)}`);
    check((await page.locator("body").innerText()).includes("Invoice standard"), "the source page does not show the source");
    // More than twelve nodes match: the list stops at twelve.
    for (let i = 0; i < 14; i++) real(`more${i}`, `Invoice extra ${i}`, "what");
    await open(page, "what");
    const box2 = page.getByRole("combobox", { name: "Search the map" });
    await box2.fill("invoice");
    await page.getByRole("option").first().waitFor({ timeout: T });
    check((await page.getByRole("option").count()) === 12, `${await page.getByRole("option").count()} rows`);
    check((await page.getByRole("listbox").innerText()).includes("Invoice ghost") === false, "the ghost is listed");
  } else {
    throw new Error(`FAIL: no scenario ${scenario}`);
  }
} catch (e) {
  failure = e;
}
try {
  await browser?.close();
} catch {}
await stopServer();
rmSync(scratch, { recursive: true, force: true });
if (failure) {
  console.log(String((failure as Error).stack ?? failure));
  process.exit(1);
}
console.log("ok");
process.exit(0);
