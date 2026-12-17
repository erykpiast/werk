// v0/16 steps: the map home in a browser, on a copy of the base project.
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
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

const WHAT_TITLE = "What the fixture shop does, written as one very long title that has to be cut with an ellipsis and never spill out of its box";
const HOW_TITLE = "How the fixture shop is built, with an equally long title that only fits the pane when the label is truncated";
const WHAT_WHY = "The shop sells **one thing** and takes **payment** at the door. It keeps `an-extremely-long-unbroken-code-token-that-must-wrap-inside-its-box-and-never-push-the-column-wider` in a note.";
const HOW_WHY = "The shop is built in **small steps**, each one checked before the next. This paragraph is prose, so it wraps onto more lines when the column is narrow.";

// The fixture: the two top cards of the base project get a title and a why that are long.
const logFile = join(work, ".werk", "log.jsonl");
const lines = readFileSync(logFile, "utf8").trim().split("\n").map((l) => JSON.parse(l));
for (const e of lines) {
  if (e.type === "map:root-added" && e.id === "what") Object.assign(e, { title: WHAT_TITLE, why: WHAT_WHY });
  if (e.type === "map:root-added" && e.id === "how") Object.assign(e, { title: HOW_TITLE, why: HOW_WHY });
}
writeFileSync(logFile, `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);

// The server: the checkout's own command line when it has a built client, else its own core with a client built in a scratch folder.
const scratch = mkdtempSync(join(tmpdir(), "werk-u16-"));
let args: string[];
if (existsSync(join(root, "dist", "client", "index.html"))) {
  args = [join(root, "core/program/src/cli.ts"), "serve", "--idle-exit-ms", "600000"];
} else {
  const dist = join(scratch, "dist");
  const b = Bun.spawnSync([join(root, "node_modules/.bin/vite"), "build", "--config", join(here, "u16_vite.config.ts")], {
    cwd: here,
    env: { ...process.env, WERK_HELDOUT_DIST: dist },
    stdout: "pipe",
    stderr: "pipe",
  });
  check(b.exitCode === 0, `client build failed: ${b.stdout}${b.stderr}`);
  args = [join(here, "u16_core.ts"), work, dist];
}
const server = Bun.spawn([process.execPath, ...args], { cwd: work, stdout: "pipe", stderr: "pipe", env: process.env });
let seen = "";
const url = await new Promise<string>((resolve, reject) => {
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
  void pump(server.stdout);
  void pump(server.stderr);
});

const chatWidth = async (page: Page) => Math.round((await page.locator('[data-pane="right"]').boundingBox())?.width ?? 0);
const leftWidth = async (page: Page) => Math.round((await page.locator('[data-pane="left"]').boundingBox())?.width ?? 0);
// The page's colours can be in any colour syntax, so a pixel of a canvas turns the body's colour into red, green and blue.
const background = (page: Page) =>
  page.evaluate(() => {
    const css = getComputedStyle(document.body).backgroundColor;
    const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D;
    ctx.canvas.width = ctx.canvas.height = 1;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, 1, 1);
    ctx.fillStyle = css;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
    return `rgb(${r}, ${g}, ${b}) from ${css}`;
  });
const lum = (c: string) => {
  const [r = 0, g = 0, b = 0] = (c.match(/rgb\((\d+), (\d+), (\d+)\)/)?.slice(1) ?? []).map(Number);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const openMap = async (page: Page) => {
  await page.goto(`${url}/map`);
  await page.locator('[data-pane="left"]').waitFor({ timeout: T });
  await page.locator('[data-handle]').waitFor({ timeout: T });
  // The client hydrates the handle: it carries its width once it runs.
  await page.waitForFunction(() => document.querySelector("[data-handle]")?.getAttribute("aria-valuenow") !== null, null, { timeout: T });
};
/** Drags the border by a distance in pixels, left when negative. */
async function drag(page: Page, by: number) {
  const box = await page.locator("[data-handle]").boundingBox();
  check(box, "the drag handle has no box");
  const b = box as { x: number; y: number; width: number; height: number };
  const x = b.x + b.width / 2;
  const y = b.y + b.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + by / 2, y, { steps: 5 });
  await page.mouse.move(x + by, y, { steps: 5 });
  await page.mouse.up();
}
async function spills(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const found: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>("[data-frame] *")) {
      if (el instanceof SVGElement) continue;
      const style = getComputedStyle(el);
      if (style.display === "inline" || style.display === "contents") continue;
      const label = `${el.tagName.toLowerCase()} "${(el.textContent ?? "").trim().slice(0, 40)}"`;
      if (style.textOverflow === "ellipsis") continue;
      const sx = style.overflowX === "auto" || style.overflowX === "scroll";
      const sy = style.overflowY === "auto" || style.overflowY === "scroll";
      if (!sx && el.scrollWidth > el.clientWidth + 1) found.push(`${label}: content ${el.scrollWidth} wide in ${el.clientWidth}`);
      if (!sy && el.scrollHeight > el.clientHeight + 1) found.push(`${label}: content ${el.scrollHeight} high in ${el.clientHeight}`);
    }
    return found;
  });
}
async function strayControls(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const found: string[] = [];
    const panes = [...document.querySelectorAll<HTMLElement>("[data-pane]")].map((pane) => ({ pane, rect: pane.getBoundingClientRect() }));
    const frame = document.querySelector("[data-frame]")?.getBoundingClientRect();
    for (const el of document.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, [role="tab"], [role="separator"]')) {
      const rect = el.getBoundingClientRect();
      const name = `${el.tagName.toLowerCase()}[${el.getAttribute("role") ?? el.getAttribute("href") ?? ""}]`;
      const home = el.getAttribute("role") === "separator" ? frame : panes.find(({ pane }) => pane.contains(el))?.rect;
      if (!home) found.push(`${name}: in no pane`);
      else if (rect.left < home.left - 1 || rect.right > home.right + 1 || rect.top < home.top - 1 || rect.bottom > home.bottom + 1) found.push(`${name}: leaves its pane`);
      const at = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      if (!at || !(el === at || el.contains(at))) found.push(`${name}: covered by ${at?.tagName.toLowerCase()}`);
    }
    return found;
  });
}
const whole = async (page: Page, what: string) => {
  const a = await spills(page);
  check(a.length === 0, `${what}: text spills: ${a.join("; ")}`);
  const b = await strayControls(page);
  check(b.length === 0, `${what}: controls: ${b.join("; ")}`);
};

const browser = await chromium.launch();
let failure: unknown;
try {
  const page = await (await browser.newContext({ viewport: { width: 1400, height: 800 } })).newPage();
  if (scenario === "16.1") {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto(`${url}/map`);
    const left = page.locator('[data-pane="left"]');
    const right = page.locator('[data-pane="right"]');
    await left.waitFor({ timeout: T });
    const [l, r] = [await left.boundingBox(), await right.boundingBox()];
    check(l && r, "a pane has no box");
    check(Math.abs((l?.y ?? 0) - (r?.y ?? 1)) < 2 && (l?.x ?? 0) + (l?.width ?? 0) <= (r?.x ?? 0) + 1, "the panes are not side by side");
    const what = page.locator('[data-card="what"]');
    const how = page.locator('[data-card="how"]');
    await what.waitFor({ timeout: T });
    await how.waitFor({ timeout: T });
    const [a, b] = [await what.boundingBox(), await how.boundingBox()];
    check(a && b, "a column has no box");
    check(Math.abs((a?.y ?? 0) - (b?.y ?? 1)) < 2, "the columns are not in one row");
    check(Math.abs((a?.width ?? 0) - (b?.width ?? 1)) < 2, `column widths ${a?.width} and ${b?.width} differ`);
    check((a?.x ?? 0) + (a?.width ?? 0) <= (b?.x ?? 0) + 1, "the columns overlap or are in the wrong order");
    check((await what.getByRole("heading").getAttribute("title")) === WHAT_TITLE, "requirements title missing");
    check((await how.getByRole("heading").getAttribute("title")) === HOW_TITLE, "build-rules title missing");
    check((await what.innerText()).includes("The shop sells one thing and takes payment"), "requirements why text missing");
    check((await how.innerText()).includes("The shop is built in small steps"), "build-rules why text missing");
    const tabs = left.locator('[data-header-row="2"]').getByRole("tab");
    check((await tabs.count()) >= 1, "no view tabs in the left pane header");
    check((await tabs.filter({ hasText: "Map" }).getAttribute("aria-selected")) === "true", "the Map tab is not marked open");
    check((await page.getByRole("switch").count()) === 0, "a switch is on the page");
    check((await page.getByRole("button", { name: /theme|dark|light/i }).count()) === 0, "a theme button is on the page");
  } else if (scenario === "16.2") {
    await page.emulateMedia({ colorScheme: "light" });
    await openMap(page);
    await page.evaluate(() => {
      (window as unknown as { marker: string }).marker = "same page";
    });
    const light = await background(page);
    check(lum(light) > 200, `light background ${light}`);
    await page.emulateMedia({ colorScheme: "dark" });
    const dark = await background(page);
    check(lum(dark) < 60, `dark background ${dark}`);
    check(await page.locator('[data-card="what"]').isVisible(), "requirements card gone in dark");
    check(await page.locator('[data-card="how"]').isVisible(), "build-rules card gone in dark");
    check((await page.evaluate(() => (window as unknown as { marker?: string }).marker)) === "same page", "the page reloaded");
    await page.emulateMedia({ colorScheme: "light" });
    const again = await background(page);
    check(again === light && lum(again) > 200, `background after light again ${again}`);
    check((await page.evaluate(() => (window as unknown as { marker?: string }).marker)) === "same page", "the page reloaded at the second change");
  } else if (scenario === "16.3") {
    await openMap(page);
    const before = await chatWidth(page);
    const leftBefore = await leftWidth(page);
    await drag(page, -200);
    check((await chatWidth(page)) === before + 200, `right pane ${await chatWidth(page)}, wanted ${before + 200}`);
    check((await leftWidth(page)) >= 480, `left pane ${await leftWidth(page)} is under 480`);
    check((await leftWidth(page)) === leftBefore - 200, "the left pane did not give 200 pixels");
    const kept = await chatWidth(page);
    await drag(page, -3000);
    check((await leftWidth(page)) === 480, `left pane ${await leftWidth(page)} after a far left drag, wanted 480`);
    check((await chatWidth(page)) === 1400 - 480, `right pane ${await chatWidth(page)} after a far left drag`);
    await drag(page, 3000);
    check((await chatWidth(page)) === 320, `right pane ${await chatWidth(page)} after a far right drag, wanted 320`);
    const stray = await strayControls(page);
    check(stray.length === 0, `controls: ${stray.join("; ")}`);
    // Back to a known width, then reload.
    await drag(page, -(kept - 320));
    check((await chatWidth(page)) === kept, `could not return to ${kept}: ${await chatWidth(page)}`);
    await page.reload();
    await page.locator('[data-pane="right"]').waitFor({ timeout: T });
    check((await chatWidth(page)) === kept, `after the reload the right pane is ${await chatWidth(page)}, wanted ${kept}`);
  } else if (scenario === "16.4") {
    await openMap(page);
    await drag(page, -3000);
    check((await leftWidth(page)) === 480, `left pane ${await leftWidth(page)}`);
    await whole(page, "left 480, light");
    await drag(page, 3000);
    check((await chatWidth(page)) === 320, `right pane ${await chatWidth(page)}`);
    await whole(page, "right 320, light");
    await page.emulateMedia({ colorScheme: "dark" });
    check(lum(await background(page)) < 60, "the page is not dark");
    await whole(page, "right 320, dark");
  } else if (scenario === "16.5") {
    const r1 = await page.goto(`${url}/map/what/does-not-exist/extra`);
    check(/not found/i.test(await page.locator("body").innerText()), "no not-found text at /map/what/does-not-exist/extra");
    check((await page.locator("[data-frame]").count()) === 0 && (await page.locator('[data-page="home"]').count()) === 0, "a two-pane map home shows at the unknown address");
    check(r1?.status() === 404, `status ${r1?.status()}`);
    await page.goto(`${url}/flow`);
    check(/not found/i.test(await page.locator("body").innerText()), "no not-found text at /flow");
    await page.goto(`${url}/map`);
    const what = page.locator('[data-card="what"]');
    const how = page.locator('[data-card="how"]');
    await what.waitFor({ timeout: T });
    const [a, b] = [await what.boundingBox(), await how.boundingBox()];
    check(a && b && Math.abs(a.y - b.y) < 2 && a.x + a.width <= b.x + 1, "the two cards are not side by side at /map");
  } else {
    throw new Error(`unknown scenario ${scenario}`);
  }
} catch (e) {
  failure = e;
}
await browser.close();
server.kill("SIGTERM");
await Promise.race([server.exited, Bun.sleep(5000)]);
server.kill("SIGKILL");
rmSync(scratch, { recursive: true, force: true });
if (failure) {
  console.error(failure instanceof Error ? failure.message : String(failure));
  process.exit(1);
}
console.log(`ok ${scenario}`);
process.exit(0);
