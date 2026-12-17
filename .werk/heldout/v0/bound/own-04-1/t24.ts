// v0/24 browser steps: a real server on a copy of the base project, driven with Playwright.
import { chromium, type Page } from "@playwright/test";

const root = process.env.WERK_ROOT as string;
const main = `${root}/server/cli/main.ts`;
const scenario = process.argv[2];
const spawnEnv = { ...process.env };

async function werkOut(...args: string[]): Promise<string> {
  const p = Bun.spawn([process.execPath, main, ...args], {
    stdout: "pipe",
    stderr: "pipe",
    env: spawnEnv,
  });
  const [o, e] = [await new Response(p.stdout).text(), await new Response(p.stderr).text()];
  if ((await p.exited) !== 0) throw new Error(`werk ${args.join(" ")} failed: ${o}${e}`);
  return o;
}
const werk = async (...args: string[]) => void (await werkOut(...args));
async function add(id: string, title: string, parent: string): Promise<void> {
  await werk("add", id, "--title", title, "--why", `Why of ${id}.`, "--body", `Body of ${id}.`, "--parent", parent);
}
async function card(id: string, title: string, parent: string): Promise<void> {
  await add(id, title, parent);
  await werk("accept", id, "--actor", "you");
}
async function decided(id: string, title: string, parent = "what"): Promise<void> {
  await card(id, title, parent);
  await werk("who", id, "me");
  await werk("add", `${id}:opt0`, "--kind", "option", "--title", `Other ${id}`, "--why_not", "no");
  await werk("link", `${id}:opt0`, id, "--type", "alternative_to");
  await werk("accept", `${id}:opt0`, "--actor", "you");
  await werk("kill", id, "--form", "manual", "--text", "t");
  await werk("status", id, "decided");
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
    env: spawnEnv,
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
const results = (page: Page) => page.locator("[data-result]");
const ids = async (page: Page) =>
  results(page).evaluateAll((els) => els.map((e) => e.getAttribute("data-result")));

const port = await freePort();
const base = `http://127.0.0.1:${port}`;
const browser = await chromium.launch();
let failure: unknown;
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 800 } });
  const search = page.getByRole("combobox", { name: "Search the map" });

  if (scenario === "24.1") {
    await card("c1", "Level one", "what");
    await card("c2", "Level two", "c1");
    await card("c3", "Level three", "c2");
    await card("c4", "Level four", "c3");
    await startServer(port);
    await page.goto(`${base}/v/map/c4`);
    const crumbs = page.locator('[data-part="crumbs"]');
    const nav = crumbs.locator("nav");
    await page.locator('[data-part="scope-card"]').waitFor();
    const paneW = await page.locator('[data-pane="left"]').evaluate((e) => e.clientWidth);
    check(paneW < 700, `left pane is narrow: ${paneW}`);
    const t = await nav.innerText();
    check(t.includes("…"), `ellipsis on the line: ${t}`);
    check(t.includes("Level three") && t.includes("Level four"), `last two shown: ${t}`);
    check(!t.includes("Level one") && !t.includes("Level two"), `ancestors hidden: ${t}`);
    const ys = await nav
      .locator("> *")
      .evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().y)));
    check(new Set(ys).size === 1, `one line: ${ys}`);
    const last = nav.locator("> *").last();
    check((await last.innerText()) === "Level four", "last segment is Level four");
    check((await last.evaluate((e) => e.tagName)) === "STRONG", "last segment is not a link");
    const weight = Number(await last.evaluate((e) => getComputedStyle(e).fontWeight));
    check(weight >= 600, `last segment bold: ${weight}`);
    await last.click();
    check(new URL(page.url()).pathname === "/v/map/c4", "click on the last segment does nothing");
    await page.mouse.move(0, 400);
    check((await page.locator('[data-part="crumbs-overlay"]').count()) === 0, "no overlay before hover");
    await crumbs.hover();
    const overlay = page.locator('[data-part="crumbs-overlay"]');
    await overlay.waitFor();
    const [nb, ob] = [await nav.boundingBox(), await overlay.boundingBox()];
    check(nb && ob && ob.y >= nb.y + nb.height - 4 && ob.y <= nb.y + nb.height + 12, `overlay under the line: ${JSON.stringify([nb, ob])}`);
    const ot = await overlay.innerText();
    const order = ["Home", "Level one", "Level two", "Level three", "Level four"].map((s) => ot.indexOf(s));
    check(order.every((v, i) => v >= 0 && (i === 0 || v > order[i - 1]!)), `full path in overlay: ${ot}`);
    await overlay.getByRole("link", { name: "Level two" }).click();
    await page.waitForURL(/\/v\/map\/c2$/);
    await nav.locator('[data-part="scope-card"]', { hasText: "Level two" }).waitFor();
  } else if (scenario === "24.2") {
    await card("how-stack", "The stack", "how");
    await card("vi-how-notes", "Vi notes", "what");
    await startServer(port);
    await page.goto(`${base}/v/map`);
    await search.waitFor();
    await search.fill("#how");
    await results(page).first().waitFor();
    const got = await ids(page);
    check(JSON.stringify(got) === JSON.stringify(["how", "how-stack", "vi-how-notes"]), `order: ${got}`);
    for (const row of await results(page).all()) {
      check((await row.locator('[data-part="dot"]').count()) === 1, "row has a status dot");
      const code = row.locator("code");
      check((await code.innerText()) === (await row.getAttribute("data-result")), "row has the id label");
      check((await row.innerText()).trim().length > (await code.innerText()).length, "row has a title");
      const col = await code.evaluate((e) => getComputedStyle(e).color);
      const ok = /^oklch\([\d.]+ 0[ )]/.test(col) || (() => {
        const [r, g, b] = (col.match(/\d+/g) ?? []).map(Number);
        return Math.abs(r! - g!) < 20 && Math.abs(g! - b!) < 20;
      })();
      check(ok, `id label is grey: ${col}`);
      const fs = await code.evaluate((e) => Number.parseFloat(getComputedStyle(e).fontSize));
      check(fs <= 13, `id label is small: ${fs}`);
    }
    const sel = () => page.locator('[data-result][data-selected="true"]').getAttribute("data-result");
    check((await sel()) === "how", "first row selected");
    await search.press("ArrowDown");
    check((await sel()) === "how-stack", "down selects the second row");
    await search.press("ArrowUp");
    check((await sel()) === "how", "up returns to the first row");
    await search.press("Enter");
    await page.waitForURL(/\/v\/map\/how$/);
    await page.locator('[data-part="scope-card"]', { hasText: "build rules" }).waitFor();
    await search.fill("build");
    await search.press("Escape");
    check((await search.inputValue()) === "", "Escape clears the box");
  } else if (scenario === "24.3") {
    for (let i = 1; i <= 14; i++) {
      const n = String(i).padStart(2, "0");
      await card(`seat${n}`, `Pricing ${n}`, "what");
      if (i === 5) await add("ghostcard", "Seat ghost", "what");
    }
    await startServer(port);
    await page.goto(`${base}/v/map`);
    await search.waitFor();
    await search.fill("seat");
    await results(page).first().waitFor();
    const got = await ids(page);
    const want = Array.from({ length: 12 }, (_, i) => `seat${String(i + 1).padStart(2, "0")}`);
    check(JSON.stringify(got) === JSON.stringify(want), `twelve rows in map order: ${got}`);
    check(!got.includes("ghostcard"), "ghost not listed");
    await search.fill("ghost");
    await page.waitForTimeout(300);
    check((await results(page).count()) === 0, "ghost not found by its own id either");
    await search.fill("seat");
    await results(page).first().waitFor();
    await page.locator('[data-result="seat07"]').click();
    await page.waitForURL(/\/v\/map\/seat07$/);
    await page.locator('[data-part="scope-card"]', { hasText: "Pricing 07" }).waitFor();
  } else if (scenario === "24.4") {
    await decided("basis", "Basis");
    await decided("stalecard", "Stale card");
    await werk("link", "stalecard", "basis", "--type", "depends_on", "--why", "stalecard takes from basis");
    await decided("pbase", "Pbase");
    await decided("pausedcard", "Paused card");
    await werk("link", "pausedcard", "pbase", "--type", "depends_on", "--why", "pausedcard takes from pbase");
    await decided("done", "Done card");
    await card("openone", "Open one", "what");
    await card("protoone", "Proto one", "what");
    await werk("status", "protoone", "proto");
    await werk("reopen", "pbase", "--reason", "postponed", "--why", "later");
    await werk("reopen", "basis", "--reason", "invalidated", "--why", "changed");
    const cli = await werkOut("show", "what");
    const line = cli.split("\n").find((l) => l.trim().startsWith("rollup:"));
    check(line, `rollup line in show: ${cli}`);
    const num = (w: string) => Number(new RegExp(`(\\d+) ${w}\\b`).exec(line!)?.[1] ?? 0);
    const want: Record<string, number> = {
      cards: num("cards"),
      open: num("open"),
      proto: num("proto"),
      decided: num("decided"),
      unchallenged: num("unchallenged"),
      stale: num("stale"),
      postponed: num("postponed") + num("paused"),
    };
    check(want.open! > 0 && want.proto! > 0 && want.decided! > 0 && want.stale! > 0 && want.postponed! > 0, `seed is rich: ${line}`);
    await startServer(port);
    await page.goto(`${base}/v/map/what`);
    const counts = page.locator("[data-count]");
    await counts.first().waitFor();
    const got = await counts.evaluateAll((els) =>
      els.map((e) => ({
        key: e.getAttribute("data-count") as string,
        n: Number((e.textContent ?? "").trim()),
        title: e.getAttribute("title") ?? "",
      })),
    );
    const order = ["cards", "open", "proto", "decided", "unchallenged", "stale", "postponed"];
    const keys = got.map((g) => g.key);
    check(keys[0] === "cards", `total first: ${keys}`);
    check(JSON.stringify(keys) === JSON.stringify(order.filter((k) => want[k]! > 0)), `order and no zeros: ${keys} vs ${line}`);
    for (const g of got) {
      check(g.title.length > 0, `title on ${g.key}`);
      check(g.n === want[g.key], `${g.key}: header ${g.n}, cli ${want[g.key]} (${line})`);
    }
    const hov = page.locator('[data-count="stale"]');
    await hov.hover();
    check(((await hov.getAttribute("title")) ?? "").toLowerCase().includes("stale"), "stale title names the count");
    const shapes = await page.evaluate(() =>
      Object.fromEntries(
        [...document.querySelectorAll("[data-count]")].map((e) => [
          e.getAttribute("data-count"),
          e.querySelector("span")?.className.includes("border-2") ? "ring" : e.querySelector("span.rounded-full") ? "dot" : "none",
        ]),
      ),
    );
    check(shapes.open === "dot" && shapes.proto === "dot" && shapes.decided === "dot", `dots: ${JSON.stringify(shapes)}`);
    check(shapes.stale === "ring", `rings: ${JSON.stringify(shapes)}`);
  } else if (scenario === "24.5") {
    await card("kid1", "First kid", "what");
    await startServer(port);
    await page.goto(`${base}/v/map/what`);
    await page.getByText("First kid").first().waitFor();
    const counts = page.locator('[data-count="cards"]');
    await counts.waitFor();
    const before = Number(((await counts.textContent()) ?? "").trim());
    const decidedBefore = await page.locator('[data-count="open"]').textContent().catch(() => null);
    await page.evaluate(() => ((window as unknown as { marker: string }).marker = "same-document"));
    await add("newkid", "Brand new child", "what");
    await werk("accept", "newkid", "--actor", "you");
    await page.locator('[data-slot="view"]').getByText("Brand new child").first().waitFor({ timeout: 10000 });
    check(
      (await page.evaluate(() => (window as unknown as { marker: string }).marker)) === "same-document",
      "no reload",
    );
    const after = Number(((await counts.textContent()) ?? "").trim());
    check(after === before + 1, `total rose: ${before} -> ${after}`);
    const openAfter = await page.locator('[data-count="open"]').textContent().catch(() => null);
    check(Number(openAfter ?? 0) > Number(decidedBefore ?? 0), `open count rose: ${decidedBefore} -> ${openAfter}`);
    await search.fill("Brand new");
    await page.locator('[data-result="newkid"]').waitFor({ timeout: 5000 });
  } else throw new Error(`unknown scenario ${scenario}`);
  console.log(`ok ${scenario}`);
} catch (e) {
  failure = e;
} finally {
  await browser.close();
  server?.kill();
  await server?.exited;
}
if (failure) {
  console.log(String((failure as Error).stack ?? failure));
  process.exit(1);
}
process.exit(0);
