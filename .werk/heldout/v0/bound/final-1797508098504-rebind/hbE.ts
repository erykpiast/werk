// Held-out browser steps 16, 21 and 22: the map home, the card page and the header, in Chromium on a copy of the base project served by this checkout's core.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Page } from "@playwright/test";

const root = process.env.WERK_ROOT as string;
const here = process.env.WERK_HERE as string;
const work = process.env.WERK_WORK as string;
const dist = process.env.WERK_DIST as string;
const scenario = process.argv[2] as string;
const cli = `${root}/core/program/src/cli.ts`;
const T = 10000;
const check = (cond: unknown, msg: string): void => {
  if (!cond) throw new Error(`FAIL: ${msg}`);
};
const run = (args: string[]): { code: number; out: string } => {
  const r = Bun.spawnSync([process.execPath, cli, ...args], { cwd: work, env: process.env });
  return { code: r.exitCode ?? 1, out: `${r.stdout}${r.stderr}`.replace(/Internal error: directory mismatch[^\n]*\n?/g, "") };
};
const ok = (...args: string[]): string => {
  const r = run(args);
  if (r.code !== 0) throw new Error(`FAIL: werk ${args.join(" ")} exit ${r.code}: ${r.out}`);
  return r.out;
};
const card = (id: string, title: string, parent = "what", extra: string[] = []) => {
  ok("add", id, "--title", title, "--why", `Why text for ${title}.`, "--parent", parent, ...extra);
  ok("accept", id, "--actor", "you");
};
const decide = (id: string, title: string, parent = "what") => {
  card(id, title, parent, ["--who", "me", "--unchallenged", "no option was weighed"]);
  ok("kill", id, "--form", "revisit");
  ok("status", id, "decided");
};
const setWhy = (id: string, why: string) => {
  ok("propose", id, "--why", why);
  ok("accept", id, "--actor", "you");
};

/** The command line starts a core of its own for the folder. It must stop before the core with the built client takes the map. */
async function stopCli(): Promise<void> {
  const info = join(work, ".werk", "core.json");
  if (!(await Bun.file(info).exists())) return;
  const pid = Number(/"pid":(\d+)/.exec(await Bun.file(info).text())?.[1]);
  if (!pid) return;
  try {
    process.kill(pid, "SIGTERM");
  } catch {}
  for (let i = 0; i < 100; i++) {
    try {
      process.kill(pid, 0);
    } catch {
      return;
    }
    await Bun.sleep(100);
  }
}

let server: ReturnType<typeof Bun.spawn> | undefined;
async function serve(port?: number): Promise<string> {
  await stopCli();
  const args = [process.execPath, `${here}/hbE_core.ts`, work, dist];
  if (port) args.push(String(port));
  const proc = Bun.spawn(args, { cwd: work, stdout: "pipe", stderr: "pipe", env: process.env });
  server = proc;
  let seen = "";
  return await new Promise<string>((resolve, reject) => {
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
  const proc = server;
  if (!proc) return;
  proc.kill("SIGTERM");
  await Promise.race([proc.exited, Bun.sleep(8000)]);
  proc.kill("SIGKILL");
  server = undefined;
}

const titleOf = (id: string): string => {
  const lines = readFileSync(join(work, ".werk", "log.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  return lines.find((x) => x.type === "map:root-added" && x.id === id).title as string;
};

const chatWidth = async (page: Page) => Math.round((await page.locator('[data-pane="right"]').boundingBox())?.width ?? 0);
const leftWidth = async (page: Page) => Math.round((await page.locator('[data-pane="left"]').boundingBox())?.width ?? 0);
async function drag(page: Page, by: number) {
  const box = await page.locator("[data-handle]").boundingBox();
  if (!box) throw new Error("FAIL: the drag handle has no box");
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + by / 2, y, { steps: 5 });
  await page.mouse.move(x + by, y, { steps: 5 });
  await page.mouse.up();
}

/** Every element whose content is wider or taller than its box, minus boxes that scroll or cut their text with an ellipsis on purpose. */
const spills = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const found: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>("[data-frame] *")) {
      if (el instanceof SVGElement) continue;
      const style = getComputedStyle(el);
      if (style.display === "inline" || style.display === "contents") continue;
      const label = `${el.tagName.toLowerCase()} "${(el.textContent ?? "").trim().slice(0, 40)}"`;
      if (style.textOverflow === "ellipsis") {
        if (el.scrollWidth > el.clientWidth && el.closest("[title]") === null) found.push(`${label}: cut with no title`);
        continue;
      }
      const sx = style.overflowX === "auto" || style.overflowX === "scroll";
      const sy = style.overflowY === "auto" || style.overflowY === "scroll";
      if (!sx && el.scrollWidth > el.clientWidth + 1) found.push(`${label}: content ${el.scrollWidth} wide in a box ${el.clientWidth} wide`);
      if (!sy && el.scrollHeight > el.clientHeight + 1) found.push(`${label}: content ${el.scrollHeight} high in a box ${el.clientHeight} high`);
    }
    return found;
  });
/** Every visible control that leaves its pane, or that another element covers. */
const strays = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const found: string[] = [];
    const panes = [...document.querySelectorAll<HTMLElement>("[data-pane]")].map((pane) => ({ pane, rect: pane.getBoundingClientRect() }));
    const frame = document.querySelector("[data-frame]")?.getBoundingClientRect();
    for (const el of document.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, [role="tab"], [role="separator"]')) {
      if (!el.checkVisibility({ visibilityProperty: true })) continue;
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

/** The colour as red, green, blue, alpha, whatever notation the style gives. */
const rgba = (page: Page, css: string): Promise<number[]> =>
  page.evaluate((c) => {
    const ctx = document.createElement("canvas").getContext("2d") as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = c;
    ctx.fillRect(0, 0, 1, 1);
    return [...ctx.getImageData(0, 0, 1, 1).data];
  }, css);

let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
let failure: unknown;
try {
  const long = "A card whose title is far too long for any breadcrumb or tile in a pane of the smallest width that the layout allows";
  if (scenario.startsWith("16.")) {
    setWhy("what", "The shop sells **one thing** and takes payment at the door.");
    setWhy("how", "The shop is built in small steps, each one checked before the next.");
    if (scenario === "16.4") card("long-card", long, "what");
  } else if (scenario === "21.1") {
    decide("retry-once", "Retry a failed payment once");
    card("kid-one", "Kid one", "retry-once");
    card("kid-two", "Kid two", "retry-once");
    ok("add", "kid-ghost", "--title", "A proposed kid", "--why", "Nobody accepted it.", "--parent", "retry-once");
  } else if (scenario === "21.2") {
    decide("base", "Base decision");
    decide("user", "A card that uses the base");
    ok("link", "user", "base", "--type", "depends_on", "--why", "user takes base");
    // The link must exist before the base reopens, so the user goes stale. The user was decided before the link: decide it again.
    ok("reopen", "base", "--reason", "invalidated", "--why", "It was wrong.");
    card("other", "Other card", "what");
    ok("add", "other:opt0", "--kind", "option", "--title", "Another way", "--why_not", "It lost.");
    ok("link", "other:opt0", "other", "--type", "alternative_to");
    ok("accept", "other:opt0", "--actor", "you");
  } else if (scenario === "21.5") {
    card("parent-card", "Parent card of the shop");
    card("kid-one", "Kid one", "parent-card");
    card("kid-two", "Kid two", "parent-card");
  } else if (scenario.startsWith("22.")) {
    if (scenario === "22.1" || scenario === "22.2") {
      card("c1", "Checkout rules", "what");
      card("c2", "Payment rules", "c1");
      card("c3", "Retry limits", "c2");
    } else if (scenario === "22.4") {
      for (const id of ["abc", "abcd", "xabc"]) card(id, `Title of ${id}`, "what");
    } else if (scenario === "22.5") {
      card("inv-card", "Invoice card", "what");
      ok("add", "inv-card:opt0", "--kind", "option", "--title", "Invoice option", "--why_not", "It lost.");
      ok("link", "inv-card:opt0", "inv-card", "--type", "alternative_to");
      ok("accept", "inv-card:opt0", "--actor", "you");
      ok("add", "inv-src", "--kind", "source", "--title", "Invoice source", "--url", "https://example.com/invoice", "--finding", "Found in the invoice study.");
      ok("link", "inv-card", "inv-src", "--type", "supported_by");
      ok("accept", "inv-src", "--actor", "you");
      ok("add", "ghost-inv", "--title", "Invoice ghost", "--why", "Nobody accepted it.", "--parent", "what");
    }
  }

  const url = await serve();
  browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page: Page = await ctx.newPage();
  const searchBox = page.getByRole("combobox", { name: "Search the map" });

  if (scenario === "16.1") {
    await page.goto(`${url}/map`);
    const left = page.locator('[data-pane="left"]');
    const right = page.locator('[data-pane="right"]');
    await left.waitFor({ timeout: T });
    const [l, r] = [await left.boundingBox(), await right.boundingBox()];
    check(l && r && Math.abs(l.y - r.y) < 2 && l.x + l.width <= r.x + 1, `two panes side by side: ${JSON.stringify([l, r])}`);
    const what = page.locator('[data-card="what"]');
    const how = page.locator('[data-card="how"]');
    await what.waitFor({ timeout: T });
    const [a, b] = [await what.boundingBox(), await how.boundingBox()];
    check(a && b && Math.abs(a.y - b.y) < 2, "the two columns share a top");
    check(a && b && Math.abs(a.width - b.width) < 2, `equal widths: ${a?.width} ${b?.width}`);
    check(a && b && a.x + a.width <= b.x + 1, "requirements left of build rules");
    check(a && l && a.x >= l.x - 1 && (b ? b.x + b.width : 0) <= l.x + l.width + 1, "both columns lie in the left pane");
    check((await what.innerText()).includes(titleOf("what")), "what shows its title");
    check((await how.innerText()).includes(titleOf("how")), "how shows its title");
    check((await what.innerText()).includes("one thing"), `what shows its why: ${await what.innerText()}`);
    check((await how.innerText()).includes("small steps"), "how shows its why");
    const tabs = left.locator('[data-header-row="1"], [data-header-row="2"]').getByRole("tab");
    check((await tabs.count()) >= 2, "a row of view tabs");
    const mapTab = left.getByRole("tab", { name: "Map" });
    check((await mapTab.getAttribute("aria-selected")) === "true", "the Map tab is marked open");
    check((await page.getByRole("switch").count()) === 0, "no switch");
    check((await page.getByRole("button", { name: /theme|dark mode|light mode/i }).count()) === 0, "no theme toggle button");
    check((await page.getByRole("checkbox", { name: /theme|dark/i }).count()) === 0, "no theme checkbox");
  } else if (scenario === "16.2") {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto(`${url}/map`);
    await page.locator('[data-card="what"]').waitFor({ timeout: T });
    await page.evaluate(() => {
      (window as unknown as { marker: string }).marker = "same page";
    });
    const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    const lum = async () => {
      const [r, g, b] = await rgba(page, await bg());
      return (0.2126 * (r as number) + 0.7152 * (g as number) + 0.0722 * (b as number)) / 255;
    };
    check((await lum()) > 0.7, `light background first: ${await bg()}`);
    await page.emulateMedia({ colorScheme: "dark" });
    await page.waitForFunction(() => matchMedia("(prefers-color-scheme: dark)").matches);
    const dark = await lum();
    check(dark < 0.3, `background turns dark: ${await bg()}`);
    check((await page.locator('[data-card="what"]').isVisible()) && (await page.locator('[data-card="how"]').isVisible()), "both top cards stay");
    check((await page.evaluate(() => (window as unknown as { marker?: string }).marker)) === "same page", "no reload on dark");
    await page.emulateMedia({ colorScheme: "light" });
    await page.waitForFunction(() => matchMedia("(prefers-color-scheme: light)").matches);
    check((await lum()) > 0.7, `background turns light again: ${await bg()}`);
    check((await page.evaluate(() => (window as unknown as { marker?: string }).marker)) === "same page", "no reload on light");
  } else if (scenario === "16.3") {
    await page.setViewportSize({ width: 1400, height: 800 });
    await page.goto(`${url}/map`);
    await page.locator("[data-handle]").waitFor({ timeout: T });
    const before = await chatWidth(page);
    await drag(page, -200);
    check((await chatWidth(page)) === before + 200, `right pane 200 wider: ${before} -> ${await chatWidth(page)}`);
    check((await leftWidth(page)) >= 480, `left not narrower than 480: ${await leftWidth(page)}`);
    const widened = await chatWidth(page);
    await drag(page, -3000);
    check((await leftWidth(page)) === 480, `left stops at 480: ${await leftWidth(page)}`);
    check((await chatWidth(page)) === 1400 - 480, `right stops where left is 480: ${await chatWidth(page)}`);
    await drag(page, 3000);
    check((await chatWidth(page)) === 320, `right stops at 320: ${await chatWidth(page)}`);
    const stray = await strays(page);
    check(stray.length === 0, `controls inside their panes: ${stray.join("; ")}`);
    // The width to keep over a reload is the one the person left: drag back to a known width first.
    await drag(page, -(widened - 320));
    const kept = await chatWidth(page);
    await page.reload();
    await page.locator("[data-handle]").waitFor({ timeout: T });
    check((await chatWidth(page)) === kept, `reload keeps the width: ${kept} -> ${await chatWidth(page)}`);
  } else if (scenario === "16.4") {
    await page.setViewportSize({ width: 1400, height: 800 });
    await page.goto(`${url}/map`);
    await page.locator("[data-handle]").waitFor({ timeout: T });
    const holds = async (label: string) => {
      const s = await spills(page);
      check(s.length === 0, `${label}: text spills: ${s.join("; ")}`);
      const c = await strays(page);
      check(c.length === 0, `${label}: controls: ${c.join("; ")}`);
    };
    for (const path of ["/map", "/map/long-card"]) {
      await page.goto(`${url}${path}`);
      await page.locator("[data-handle]").waitFor({ timeout: T });
      await page.locator('[data-card], [data-hero]').first().waitFor({ timeout: T });
      await drag(page, -3000);
      check((await leftWidth(page)) === 480, `left is 480: ${await leftWidth(page)}`);
      await holds(`${path} left 480 light`);
      await drag(page, 3000);
      check((await chatWidth(page)) === 320, `right is 320: ${await chatWidth(page)}`);
      await holds(`${path} right 320 light`);
      await page.emulateMedia({ colorScheme: "dark" });
      await page.waitForFunction(() => matchMedia("(prefers-color-scheme: dark)").matches);
      await holds(`${path} right 320 dark`);
      await drag(page, -3000);
      await holds(`${path} left 480 dark`);
      await page.emulateMedia({ colorScheme: "light" });
    }
  } else if (scenario === "16.5") {
    for (const path of ["/map/what/does-not-exist/extra", "/flow"]) {
      const response = await page.goto(`${url}${path}`);
      await page.waitForTimeout(300);
      const text = await page.locator("body").innerText();
      check(/not found/i.test(text), `${path}: the page says not found: ${text.slice(0, 300)}`);
      check((await page.locator('[data-card="what"][data-card="what"], [data-pane="left"] [data-card="how"]').count()) === 0, `${path}: no map home`);
      check(response?.status() === 404, `${path}: status ${response?.status()}`);
    }
    await page.goto(`${url}/map`);
    const a = page.locator('[data-card="what"]');
    const b = page.locator('[data-card="how"]');
    await a.waitFor({ timeout: T });
    const [x, y] = [await a.boundingBox(), await b.boundingBox()];
    check(x && y && Math.abs(x.y - y.y) < 2 && x.x + x.width <= y.x + 1, "/map shows both top cards side by side");
  } else if (scenario === "21.1") {
    await page.goto(`${url}/map/retry-once`);
    const check21 = async (label: string) => {
      const hero = page.locator('[data-hero="retry-once"]');
      await hero.waitFor({ timeout: T });
      const tags = hero.locator('[data-row="tags"]');
      const text = await tags.innerText();
      check(text.includes("retry-once"), `${label}: id tag`);
      check((await tags.locator('[data-tag="kind"]').innerText()).trim() === "card", `${label}: kind tag`);
      check((await tags.locator('[data-tag="status"]').innerText()).includes("decided"), `${label}: status tag`);
      check((await tags.locator('[data-tag="who"]').count()) === 1, `${label}: who tag`);
      const tagsBox = await tags.boundingBox();
      const heading = hero.getByRole("heading", { name: "Retry a failed payment once" });
      const hb = await heading.boundingBox();
      check(tagsBox && hb && tagsBox.y < hb.y, `${label}: tags row above the heading`);
      const sec = page.locator('[data-section="subcards"]');
      const head = await sec.locator("h2").first().innerText();
      check(/3/.test(head), `${label}: sub-cards heading counts three: ${head}`);
      const tiles = sec.locator("[data-tile]");
      check((await tiles.count()) === 3, `${label}: three tiles`);
      const ids = await tiles.evaluateAll((all) => all.map((t) => (t as HTMLElement).dataset.tile));
      check(JSON.stringify(ids) === JSON.stringify(["kid-one", "kid-two", "kid-ghost"]), `${label}: order ${ids}`);
      for (const id of ["kid-one", "kid-two"]) {
        const t = tiles.filter({ has: page.locator(`[data-row="meta"]`) }).locator(`xpath=self::*[@data-tile="${id}"]`);
        check((await t.count()) === 1 && (await t.locator("svg").count()) >= 1, `${label}: ${id} has a status icon and a meta row`);
        check((await t.innerText()).includes(`Why text for ${id === "kid-one" ? "Kid one" : "Kid two"}`), `${label}: ${id} why line`);
        check((await t.getAttribute("data-ghost")) === null, `${label}: ${id} is real`);
      }
      const ghost = tiles.nth(2);
      check((await ghost.getAttribute("data-ghost")) !== null, `${label}: ghost tile last`);
      check((await ghost.locator('[data-tag="proposed"]').innerText()).trim() === "proposed", `${label}: badge proposed`);
      const border = await ghost.evaluate((el) => getComputedStyle(el).borderTopColor);
      const [r, g, b] = await rgba(page, border);
      check((b as number) > (r as number) + 40 && (b as number) >= (g as number), `${label}: blue border: ${border} -> ${[r, g, b]}`);
    };
    await check21("first load");
    await page.reload();
    await check21("after reload");
  } else if (scenario === "21.2") {
    await page.goto(`${url}/map/${encodeURIComponent("other:opt0")}`);
    const hero = page.locator('[data-hero="other:opt0"]');
    await hero.waitFor({ timeout: T });
    check((await hero.locator('[data-tag="kind"]').innerText()).trim() === "option", "the option opens as a card page with its hero");
    await page.goto(`${url}/map/user`);
    const sh = page.locator('[data-hero="user"]');
    await sh.waitFor({ timeout: T });
    check((await sh.locator('[data-tag="stale"]').innerText()).trim() === "stale", `tag row spells stale: ${await sh.locator('[data-row="tags"]').innerText()}`);
    check((await sh.locator('[data-tag="status"] svg').count()) >= 1, "the status icon is kept");
    const bg = await sh.evaluate((el) => getComputedStyle(el).backgroundColor);
    const [r, g, b] = await rgba(page, bg);
    check((r as number) > (g as number) + 3 && (r as number) > (b as number) + 3, `box tinted red: ${bg} -> ${[r, g, b]}`);
    await page.goto(`${url}/map/other`);
    const nb = await page.locator('[data-hero="other"]').evaluate((el) => getComputedStyle(el).backgroundColor);
    check(nb !== bg, "a card that is not stale has another background");
  } else if (scenario === "21.5") {
    await page.goto(`${url}/map/parent-card`);
    const tiles = page.locator('[data-section="subcards"] [data-tile]');
    await tiles.first().waitFor({ timeout: T });
    check((await tiles.count()) === 2, "two tiles first");
    await page.evaluate(() => Object.assign(window, { noReload: true }));
    const port = Number(new URL(url).port);
    // The command line finds the running server through the lock, so the new card goes into the same server.
    ok("add", "kid-cli", "--title", "Added from the command line", "--why", "Typed in a shell.", "--parent", "parent-card");
    ok("accept", "kid-cli", "--actor", "you");
    await page.locator('[data-tile="kid-cli"]').waitFor({ timeout: T });
    check((await tiles.count()) === 3, "three tiles after the command");
    check((await page.evaluate(() => (window as { noReload?: boolean }).noReload === true)), "no reload");
    await stopServer();
    check(run(["show", "parent-card"]).code === 0, "show works while the server is down");
    ok("add", "kid-late", "--title", "Written while the server was down", "--why", "Typed in a shell.", "--parent", "parent-card");
    ok("accept", "kid-late", "--actor", "you");
    await stopCli();
    await serve(port);
    await page.locator('[data-tile="kid-late"]').waitFor({ timeout: 25000 });
    check((await tiles.count()) === 4, `the page reads the card again: ${await tiles.count()} tiles`);
    check((await page.evaluate(() => (window as { noReload?: boolean }).noReload === true)), "no reload after the restart");
  } else if (scenario === "22.1") {
    await page.setViewportSize({ width: 1000, height: 800 });
    await page.goto(`${url}/map/c3`);
    const line = page.locator('[data-crumbs="line"]');
    await line.waitFor({ timeout: T });
    check((await leftWidth(page)) < 700, `left pane narrower than 700: ${await leftWidth(page)}`);
    const vis = line.locator("li:visible");
    const texts = (await vis.allInnerTexts()).map((s) => s.replace(/^\/\s*/, "").trim());
    check(texts.length === 4, `four visible segments: ${JSON.stringify(texts)}`);
    check(texts[0] === "Home" && texts[2] === "Payment rules" && texts[3] === "Retry limits", `Home, ellipsis, parent, card: ${JSON.stringify(texts)}`);
    check((await line.locator('[data-crumbs="ellipsis"]').isVisible()), "ellipsis visible");
    const bold = await line.locator('[aria-current="page"]').evaluate((el) => Number(getComputedStyle(el).fontWeight));
    check(bold >= 600, `current segment bold: ${bold}`);
    const box = await line.boundingBox();
    check(box && box.height < 24, `one line: ${box?.height}`);
    const overlay = page.locator('[data-crumbs="overlay"]');
    check(!(await overlay.isVisible()), "overlay closed before hover");
    await line.hover();
    await overlay.waitFor({ state: "visible", timeout: T });
    const ob = await overlay.boundingBox();
    check(box && ob && ob.y >= box.y + box.height - 1, "overlay just under the line");
    const full = await overlay.innerText();
    for (const t of ["Home", "Checkout rules", "Payment rules", "Retry limits"]) check(full.includes(t), `overlay holds ${t}: ${full}`);
    check(await line.isVisible(), "the line is still visible");
    const lb = await line.boundingBox();
    check(lb && lb.height > 0, "line still has a box under the pointer");
    await overlay.getByRole("link", { name: "Checkout rules" }).hover();
    await overlay.getByRole("link", { name: "Checkout rules" }).click();
    await page.waitForURL(`${url}/map/c1`, { timeout: T });
    await page.locator('[data-hero="c1"]').waitFor({ timeout: T });
  } else if (scenario === "22.2") {
    await page.setViewportSize({ width: 1500, height: 800 });
    await page.goto(`${url}/map/c3`);
    const line = page.locator('[data-crumbs="line"]');
    await line.waitFor({ timeout: T });
    check((await leftWidth(page)) >= 700, `left pane at least 700: ${await leftWidth(page)}`);
    const texts = (await line.locator("li:visible").allInnerTexts()).map((s) => s.replace(/^\/\s*/, "").trim());
    check(texts.length === 5 && texts[0] === "Home" && texts[2] === "Checkout rules" && texts[3] === "Payment rules" && texts[4] === "Retry limits", `Home, ellipsis and the last three: ${JSON.stringify(texts)}`);
    check(await line.locator('[data-crumbs="ellipsis"]').isVisible(), "ellipsis visible");
    const bold = await line.locator('[aria-current="page"]').evaluate((el) => Number(getComputedStyle(el).fontWeight));
    check(bold >= 600, `last segment bold: ${bold}`);
    await line.locator('[aria-current="page"]').click();
    await page.waitForTimeout(400);
    check(page.url() === `${url}/map/c3`, `the open card stays: ${page.url()}`);
    check(await page.locator('[data-hero="c3"]').isVisible(), "c3 still open");
    await line.getByText("Payment rules").first().click();
    await page.waitForURL(`${url}/map/c2`, { timeout: T });
    await page.locator('[data-hero="c2"]').waitFor({ timeout: T });
  } else if (scenario === "22.3") {
    await page.setViewportSize({ width: 1000, height: 800 });
    await page.goto(`${url}/map/what`);
    const line = page.locator('[data-crumbs="line"]');
    await line.waitFor({ timeout: T });
    const texts = (await line.locator("li:visible").allInnerTexts()).map((s) => s.replace(/^\/\s*/, "").trim());
    check(texts.length === 2 && texts[0] === "Home" && texts[1] === titleOf("what"), `Home and the card title: ${JSON.stringify(texts)}`);
    const bold = await line.locator('[aria-current="page"]').evaluate((el) => Number(getComputedStyle(el).fontWeight));
    check(bold >= 600, `title bold: ${bold}`);
    await line.hover();
    await page.waitForTimeout(600);
    const overlay = page.locator('[data-crumbs="overlay"]');
    check((await overlay.count()) === 0 || !(await overlay.isVisible()), "no overlay opens");
  } else if (scenario === "22.4") {
    await page.goto(`${url}/map`);
    await searchBox.waitFor({ timeout: T });
    await searchBox.click();
    await searchBox.fill("#abc");
    const rows = page.getByRole("option");
    await rows.first().waitFor({ timeout: T });
    const ids = await rows.evaluateAll((all) => all.map((r) => (r as HTMLElement).dataset.result));
    check(JSON.stringify(ids) === JSON.stringify(["abc", "abcd", "xabc"]), `row order: ${ids}`);
    for (const id of ["abc", "abcd", "xabc"]) {
      const row = page.locator(`[data-result="${id}"]`);
      const t = await row.innerText();
      check(t.includes(`Title of ${id}`) && t.includes(id), `row ${id} shows title and id: ${t}`);
      check((await row.locator("svg, [data-dot], [data-status]").count()) >= 1, `row ${id} has a status dot`);
    }
    await searchBox.press("ArrowDown");
    await searchBox.press("Enter");
    await page.waitForURL(`${url}/map/abcd`, { timeout: T });
    await page.locator('[data-hero="abcd"]').waitFor({ timeout: T });
    await searchBox.click();
    await searchBox.fill("#abc");
    await rows.first().waitFor({ timeout: T });
    await searchBox.press("Escape");
    check((await searchBox.inputValue()) === "", "the search box is empty after Escape");
    check((await page.getByRole("option").count()) === 0, "the rows are gone");
  } else if (scenario === "22.5") {
    await page.goto(`${url}/map`);
    await searchBox.waitFor({ timeout: T });
    await searchBox.click();
    await searchBox.fill("invoice");
    const rows = page.getByRole("option");
    await rows.first().waitFor({ timeout: T });
    await page.waitForTimeout(300);
    const ids = await rows.evaluateAll((all) => all.map((r) => (r as HTMLElement).dataset.result));
    check(JSON.stringify(ids) === JSON.stringify(["inv-card", "inv-card:opt0", "inv-src"]), `card, option, source in map order: ${ids}`);
    check((await page.getByText("Invoice ghost").count()) === 0, "no ghost row");
    await page.locator('[data-result="inv-src"]').click();
    await page.waitForURL(`${url}/map/inv-src`, { timeout: T });
    await page.locator('[data-hero="inv-src"]').waitFor({ timeout: T });
    // More than twelve nodes match: the list stops at twelve.
    for (let i = 0; i < 14; i++) card(`inv-x${i}`, `Invoice extra ${i}`, "what");
    await page.goto(`${url}/map`);
    await searchBox.waitFor({ timeout: T });
    await searchBox.click();
    await searchBox.fill("invoice");
    await rows.first().waitFor({ timeout: T });
    await page.waitForTimeout(500);
    const n = await rows.count();
    check(n === 12, `twelve rows at most: ${n}`);
  } else throw new Error(`binder: unknown scenario ${scenario}`);
} catch (e) {
  failure = e;
} finally {
  await browser?.close();
  await stopServer();
  await stopCli();
}
if (failure) {
  console.error(String(failure instanceof Error ? failure.message : failure));
  process.exit(1);
}
console.log("PASS");
process.exit(0);
