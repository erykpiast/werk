// v0/27 browser steps: the header counts and the card page of a copy of the base project, in Chromium.
import { mkdtempSync, rmSync } from "node:fs";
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
const norm = (s: string) => s.replace(/\s+/g, " ").trim();

// The client is built in a scratch folder; the checkout's own core serves it.
const scratch = mkdtempSync(join(tmpdir(), "werk-z27-"));
const dist = join(scratch, "dist");
const b = Bun.spawnSync([join(root, "node_modules/.bin/vite"), "build", "--config", join(here, "u16_vite.config.ts")], {
  cwd: here,
  env: { ...process.env, WERK_HELDOUT_DIST: dist },
  stdout: "pipe",
  stderr: "pipe",
});
check(b.exitCode === 0, `client build failed: ${b.stdout}${b.stderr}`);
const server = Bun.spawn([process.execPath, join(here, "u16_core.ts"), work, dist], { cwd: work, stdout: "pipe", stderr: "pipe", env: process.env });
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

async function stop() {
  server.kill("SIGTERM");
  await Promise.race([server.exited, Bun.sleep(5000)]);
  server.kill("SIGKILL");
  rmSync(scratch, { recursive: true, force: true });
}

const open = async (page: Page, id: string) => {
  await page.goto(`${url}/map/${id}`);
  await page.locator(`[data-live="body"][data-open-card="${id}"]`).waitFor({ timeout: T });
};
/** The counts of a strip or a line: key to the text of the item. */
const items = async (page: Page, scope: string) =>
  page.locator(`${scope} [data-count]`).evaluateAll((els) =>
    els.map((e) => ({
      key: e.getAttribute("data-count") as string,
      text: (e.textContent ?? "").replace(/\s+/g, " ").trim(),
      title: e.getAttribute("title") ?? "",
      mark: (e.querySelector("[aria-hidden]")?.className as string | undefined) ?? "",
    })),
  );
const widths = (page: Page) =>
  page.locator('[data-bar] > [data-part]').evaluateAll((els) =>
    els.map((e) => ({ part: e.getAttribute("data-part") as string, width: (e as HTMLElement).style.width, cls: e.className })),
  );

const browser = await chromium.launch();
let failure: unknown;
try {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  if (scenario === "27.4") {
    await open(page, "pricing");
    await page.locator('[data-section="rollup"]').waitFor({ timeout: T });
    // Header row 2: bare numbers, then the dots.
    const head = await items(page, '[data-counts="header"]');
    check(head.map((i) => i.key).join(",") === "cards,open,decided", `header counts: ${JSON.stringify(head)}`);
    check(head[0]?.text === "4", `header total: ${head[0]?.text}`);
    check(head[1]?.text === "1", `header open: ${head[1]?.text}`);
    check(head[2]?.text === "3", `header decided: ${head[2]?.text}`);
    check(head.every((i) => i.title.length > 0), `a number has no hover title: ${JSON.stringify(head)}`);
    check(/open/.test(head[1]?.title ?? "") && /decided/.test(head[2]?.title ?? ""), `titles: ${JSON.stringify(head)}`);
    check(/status-open/.test(head[1]?.mark ?? "") && /status-decided/.test(head[2]?.mark ?? ""), `dots: ${JSON.stringify(head)}`);
    const strip = await page.locator('[data-counts="header"]').boundingBox();
    const tabs = await page.locator('[data-island="view-tabs"] > *').first().boundingBox();
    check(strip && tabs && strip.x < tabs.x, "the counts are not on the left of header row 2");
    // The card page: the bar, then the labelled line.
    const bar = await widths(page);
    const dec = bar.find((p) => p.part === "decided");
    const opn = bar.find((p) => p.part === "open");
    check(dec && Math.abs(Number.parseFloat(dec.width) - 75) < 0.5, `decided width: ${JSON.stringify(bar)}`);
    check(opn && Math.abs(Number.parseFloat(opn.width) - 25) < 0.5, `open width: ${JSON.stringify(bar)}`);
    check(bar.length === 2, `bar parts: ${JSON.stringify(bar)}`);
    const line = norm(await page.locator('[data-line="rollup"]').innerText());
    check(line.includes("this card and everything below it"), `label: ${line}`);
    check(/4 cards/.test(line) && /1 open/.test(line) && /3 decided/.test(line), `line: ${line}`);
    check(!/proto|stale|postponed|unchallenged/.test(line), `a zero count is shown: ${line}`);
    // The body comes first, then the bar.
    const text = page.getByText("Body of pricing.").first();
    const tb = await text.boundingBox();
    const bb = await page.locator("[data-bar]").boundingBox();
    check(tb && bb && tb.y + tb.height <= bb.y + 1, `the bar is not under the body: ${JSON.stringify({ tb, bb })}`);
    // A card with no children shows no counts and no bar.
    await open(page, "c1");
    check((await page.locator('[data-section="rollup"]').count()) === 0, "a leaf shows the rollup section");
    check((await page.locator('[data-counts="header"]').count()) === 0, "a leaf shows header counts");
    check((await page.locator("[data-bar]").count()) === 0, "a leaf shows a bar");
  } else if (scenario === "27.5") {
    await open(page, "rt");
    await page.locator('[data-section="rollup"]').waitFor({ timeout: T });
    const line = await items(page, '[data-line="rollup"]');
    const text = norm(await page.locator('[data-line="rollup"]').innerText());
    const stale = line.find((i) => i.key === "stale");
    const post = line.find((i) => i.key === "postponed");
    check(stale && /^1 stale$/.test(stale.text), `line stale: ${text}`);
    check(post && /^1 postponed$/.test(post.text), `line postponed: ${text}`);
    const bar = await widths(page);
    const hatched = bar.find((p) => p.part === "postponed");
    check(hatched, `no postponed part in the bar: ${JSON.stringify(bar)}`);
    check(Math.abs(Number.parseFloat(hatched?.width ?? "0") - 25) < 0.5, `postponed width: ${hatched?.width}`);
    check(/mark-stripes/.test(hatched?.cls ?? "") && /bg-muted/.test(hatched?.cls ?? ""), `postponed is not hatched grey: ${hatched?.cls}`);
    check(!bar.some((p) => p.part === "stale"), "the bar has a stale part");
    const hatch = await page
      .locator('[data-bar] [data-part="postponed"]')
      .evaluate((e) => ({ img: getComputedStyle(e).backgroundImage, w: e.getBoundingClientRect().width }));
    check(hatch.w > 0 && /gradient/.test(hatch.img), `the postponed part draws no stripes: ${JSON.stringify(hatch)}`);
    const head = await items(page, '[data-counts="header"]');
    const hs = head.find((i) => i.key === "stale");
    const hp = head.find((i) => i.key === "postponed");
    check(hs && hs.text === "1" && /border/.test(hs.mark) && !/bg-status/.test(hs.mark), `header stale ring: ${JSON.stringify(head)}`);
    check(hp && hp.text === "1" && /border/.test(hp.mark) && /dashed/.test(hp.mark), `header postponed ring: ${JSON.stringify(head)}`);
  } else throw new Error(`no scenario ${scenario}`);
} catch (e) {
  failure = e;
}
await browser.close();
await stop();
if (failure) {
  console.log(String((failure as Error).message ?? failure));
  process.exit(1);
}
console.log("browser ok");
process.exit(0);
