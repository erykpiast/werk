// v0/47 browser steps: a real server on a copy of the base project, Playwright.
import { delimiter } from "node:path";
import { chromium, type Page } from "@playwright/test";

const root = process.env.WERK_ROOT as string;
const work = process.env.WERK_WORK as string;
const scenario = process.argv[2] as string;
const main = `${root}/server/cli/main.ts`;
const env = { ...process.env, PATH: (process.env.PATH ?? "").split(delimiter).join(delimiter) };
const T = 10000;
function check(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`FAIL: ${msg}`);
}
function werk(...args: string[]): string {
  const r = Bun.spawnSync([process.execPath, main, ...args], { cwd: work, env });
  if (r.exitCode !== 0) throw new Error(`werk ${args.join(" ")}: ${r.stdout}${r.stderr}`);
  return r.stdout.toString();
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
    cwd: work,
    stdout: "pipe",
    stderr: "pipe",
    env,
  });
  for (let i = 0; i < 150; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/api/status`)).ok) return;
    } catch {}
    await Bun.sleep(100);
  }
  throw new Error("the server did not start");
}
const mk = (id: string, title: string, parent: string) => {
  werk("add", id, "--title", title, "--why", `Why of ${id}.`, "--parent", parent);
  werk("accept", id, "--actor", "you");
};

const width = (page: Page, pane: "left" | "right") =>
  page.evaluate(
    (name) => (document.querySelector(`[data-pane="${name}"]`) as HTMLElement).offsetWidth,
    pane,
  );
async function drag(page: Page, dx: number) {
  const box = await page.locator('[data-part="pane-handle"]').boundingBox();
  if (!box) throw new Error("no handle");
  const x = box.x + box.width / 2;
  const y = box.y + 200;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y, { steps: 8 });
  await page.mouse.up();
}

if (scenario === "47.3") mk("kid", "A child of how", "how");
const longTitles = [1, 2, 3, 4, 5, 6].map(
  (i) => `A very long card title for level ${i} that keeps going well past any breadcrumb box`,
);
if (scenario === "47.4") {
  let parent = "how";
  for (let i = 0; i < 6; i++) {
    mk(`deep-${i + 1}`, longTitles[i] as string, parent);
    parent = `deep-${i + 1}`;
  }
}

const port = await freePort();
const base = `http://127.0.0.1:${port}`;
const browser = await chromium.launch();
let failure: unknown;
try {
  await startServer(port);
  const context = await browser.newContext({ viewport: { width: 1400, height: 800 } });
  const page = await context.newPage();

  if (scenario === "47.1") {
    await page.goto(`${base}/map/how`);
    await page.locator('[data-pane="right"]').waitFor({ timeout: T });
    check((await width(page, "right")) === 384, `start width ${await width(page, "right")}`);
    const leftBefore = await width(page, "left");
    await drag(page, -200);
    check((await width(page, "right")) === 584, `after drag ${await width(page, "right")}`);
    const left = await width(page, "left");
    check(left === leftBefore - 200, `left pane ${left}, was ${leftBefore}`);
    await page.addInitScript(() => {
      const w: number[] = [];
      (window as unknown as { widths: number[] }).widths = w;
      const sample = () => {
        const el = document.querySelector('[data-pane="right"]') as HTMLElement | null;
        if (el) w.push(el.offsetWidth);
      };
      new MutationObserver(sample).observe(document, { childList: true, subtree: true, attributes: true });
      const tick = () => {
        sample();
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await page.reload();
    await page.locator('[data-pane="right"]').waitFor({ timeout: T });
    await page.waitForLoadState("networkidle");
    await Bun.sleep(500);
    check((await width(page, "right")) === 584, `after reload ${await width(page, "right")}`);
    const seen = await page.evaluate(() => (window as unknown as { widths: number[] }).widths);
    check(seen.length > 0, "no width sample");
    check(!seen.includes(384), `the chat pane showed at 384: ${JSON.stringify([...new Set(seen)])}`);
  } else if (scenario === "47.2") {
    await page.goto(`${base}/map`);
    await page.locator('[data-pane="right"]').waitFor({ timeout: T });
    await drag(page, 3000);
    check((await width(page, "right")) === 320, `chat ${await width(page, "right")}`);
    await drag(page, -3000);
    check((await width(page, "left")) === 480, `left ${await width(page, "left")}`);
    check((await width(page, "right")) >= 320, "chat under its minimum");
    await page.setViewportSize({ width: 700, height: 800 });
    await page.waitForTimeout(300);
    check((await width(page, "left")) >= 480, `left at 700: ${await width(page, "left")}`);
    check((await width(page, "right")) >= 320, `right at 700: ${await width(page, "right")}`);
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    check(sw > 700, `no sideways scroll: scrollWidth ${sw}`);
    await page.evaluate(() => window.scrollTo(200, 0));
    check((await page.evaluate(() => window.scrollX)) > 0, "the window did not scroll sideways");
  } else if (scenario === "47.3") {
    await page.goto(`${base}/map/how`);
    await page.locator('[data-pane="right"]').waitFor({ timeout: T });
    await drag(page, -3000);
    check((await width(page, "left")) === 480, `left ${await width(page, "left")}`);
    await page.goto(`${base}/map/how`);
    await page.locator('[data-row="controls"] [data-part="counts"] [data-count]').first().waitFor({ timeout: T });
    check((await width(page, "left")) === 480, `left after open ${await width(page, "left")}`);
    const pane = await page.locator('[data-pane="left"]').boundingBox();
    const counts = await page.locator('[data-row="controls"] [data-part="counts"]').boundingBox();
    const search = await page.locator('[data-row="controls"] [data-part="search"]').boundingBox();
    const row2 = await page.locator('[data-row="controls"]').boundingBox();
    check(pane && counts && search && row2, "missing box");
    if (!(pane && counts && search && row2)) throw new Error("unreachable");
    check(counts.x + counts.width <= search.x + 0.5, "the counts are not left of the search");
    check(counts.y >= row2.y - 0.5 && search.y >= row2.y - 0.5, "not in the second row");
    check(search.y + search.height <= row2.y + row2.height + 0.5, "search outside row 2");
    const inside = (b: { x: number; width: number }) =>
      b.x >= pane.x - 0.5 && b.x + b.width <= pane.x + pane.width + 0.5;
    check(inside(search), "the search lies outside the left pane");
    const parts = page.locator('[data-row="controls"] [data-part="search"], [data-row="controls"] [data-part="search"] input, [data-row="controls"] [data-part="counts"] [data-count]');
    check((await parts.count()) >= 3, "too few parts");
    for (const part of await parts.all()) {
      const box = await part.boundingBox();
      check(box && inside(box), `a part lies outside the pane: ${JSON.stringify(box)}`);
      const covered = await part.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return !(top && (el === top || el.contains(top)));
      });
      check(!covered, "a part is covered");
    }
    const h = page.locator('[data-pane="left"] > header');
    check((await h.getByRole("tab").count()) === 0, "the header has view tabs");
    check((await h.getByRole("button").count()) === 0, "the header has a button (project switcher)");
    check((await h.getByRole("combobox").count()) === 1, "header combobox count");
  } else if (scenario === "47.4") {
    await page.goto(`${base}/map/deep-6`);
    const last = page.locator('[data-part="scope-card"]');
    await last.waitFor({ timeout: T });
    const crumbs = page.locator('[data-part="crumbs"]');
    const nav = crumbs.locator("nav");
    const items = nav.locator(":scope > *:not([aria-hidden])");
    const texts = (await items.allTextContents()).map((s) => s.trim()).filter(Boolean);
    check(/^home$/i.test(texts[0] ?? ""), `the breadcrumbs do not start at Home: ${JSON.stringify(texts)}`);
    const nb = await nav.boundingBox();
    check(nb && nb.height <= 40, `nav height ${nb?.height}`);
    const fits = await nav.locator(":scope > *").evaluateAll((els) =>
      els.every((el) => {
        const n = (el.parentElement as HTMLElement).getBoundingClientRect();
        const r = el.getBoundingClientRect();
        return r.right <= n.right + 0.5 && r.left >= n.left - 0.5;
      }),
    );
    check(fits, "a segment ends outside the box");
    const ell = await nav.locator('[data-part="crumb"], [data-part="scope-card"]').evaluateAll((els) =>
      els.map((el) => getComputedStyle(el).textOverflow),
    );
    check(ell.length > 0 && ell.every((x) => x === "ellipsis"), `text-overflow: ${JSON.stringify(ell)}`);
    const lastEl = items.last();
    check((await lastEl.getAttribute("data-part")) === "scope-card", "the last segment is not the open card");
    check(Number(await lastEl.evaluate((e) => getComputedStyle(e).fontWeight)) >= 600, "last not bold");
    const row1 = page.locator('[data-row="scope"]');
    check((await row1.locator('[data-part="search"]').count()) === 0, "search is in row 1");
  } else if (scenario === "47.5") {
    const res = await page.goto(`${base}/map/how/extra`);
    await page.waitForLoadState("networkidle");
    const body = ((await page.locator("body").innerText()) ?? "").toLowerCase();
    check(/not found/.test(body), `no not-found message: ${body.slice(0, 200)}`);
    check((await page.locator('[data-part="crumbs"]').count()) === 0, `crumbs shown (status ${res?.status()})`);
    check((await page.locator('[data-part="counts"]').count()) === 0, "counts shown");
    check((await page.locator('[data-part="search"]').count()) === 0, "search shown");
  }
} catch (e) {
  failure = e;
}
await browser.close();
server?.kill();
if (failure) {
  console.log(String((failure as Error).stack ?? failure));
  process.exit(1);
}
console.log("ok");
process.exit(0);
