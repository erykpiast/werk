// v0/21 steps: the card page at its own address, in a real browser on a copy of the base project.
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

// A real card takes add and accept; a decided card also needs who decides and a kill criterion.
const real = (id: string, title: string, parent: string, why = `Why of ${id}.`) => {
  sh(["add", id, "--title", title, "--why", why, "--parent", parent]);
  sh(["accept", id, "--actor", "you"]);
};
const decide = (id: string, title: string, parent: string) => {
  real(id, title, parent);
  sh(["edit", id, "--who", "me"]);
  sh(["kill", id, "--form", "revisit"]);
  sh(["status", id, "decided"]);
};

const scratch = mkdtempSync(join(tmpdir(), "werk-s21-"));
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
async function startServer(port?: string): Promise<void> {
  const args = [join(here, "h21_core.ts"), work, dist, ...(port ? [port] : [])];
  const proc = Bun.spawn([process.execPath, ...args], { cwd: work, stdout: "pipe", stderr: "pipe", env: process.env });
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
const style = (loc: ReturnType<Page["locator"]>, prop: string) => loc.evaluate((e, p) => getComputedStyle(e).getPropertyValue(p), prop);
const blueish = ([r = 0, g = 0, b = 0]: number[]) => b > r + 30 && b >= g;
const reddish = ([r = 0, g = 0, b = 0]: number[]) => r > g + 15 && r > b + 15;
const marker = (page: Page) => page.evaluate(() => Object.assign(window, { noReload: true }));
const kept = (page: Page) => page.evaluate(() => (window as { noReload?: boolean }).noReload === true);
const tilesOf = (page: Page) => page.locator('[data-section="subcards"] [data-tile]');

let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
let failure: unknown;
try {
  await startServer();
  browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const page = await context.newPage();

  if (scenario === "21.1") {
    real("kid-one", "Kid one", "what", "Why one.");
    decide("retry", "Retry a failed payment once", "what");
    // The sub-cards: two real, one proposed. They are added under the decided card.
    real("sub-a", "Sub card A", "retry", "Why of A.");
    real("sub-b", "Sub card B", "retry", "Why of B.");
    sh(["add", "sub-c", "--title", "Sub card C", "--why", "Why of C.", "--parent", "retry"]);
    const hero = async () => {
      const h = page.locator('[data-hero="retry"]');
      await h.waitFor({ timeout: T });
      const tags = h.locator('[data-row="tags"]');
      const tagText = await tags.innerText();
      check(tagText.includes("retry"), `tag row lacks the id: ${tagText}`);
      check((await tags.locator('[data-tag="kind"]').innerText()).trim() === "card", "no kind tag card");
      check(/decided/.test(await tags.locator('[data-tag="status"]').innerText()), "no status tag decided");
      check((await tags.locator('[data-tag="who"]').count()) === 1 && (await tags.locator('[data-tag="who"]').innerText()).trim() !== "", "no who label");
      const heading = h.locator("h1, h2, h3").first();
      check((await heading.innerText()).trim() === "Retry a failed payment once", `heading: ${await heading.innerText()}`);
      const rowBefore = await h.evaluate((e) => {
        const row = e.querySelector('[data-row="tags"]') as Element;
        const hd = e.querySelector("h1, h2, h3") as Element;
        return !!(row.compareDocumentPosition(hd) & Node.DOCUMENT_POSITION_FOLLOWING);
      });
      check(rowBefore, "the heading does not follow the tag row");
      const sub = page.locator('[data-section="subcards"] h2');
      check(/^Sub-cards/.test((await sub.innerText()).trim()) && (await sub.locator("span").first().innerText()).trim() === "3", `sub-cards heading: ${await sub.innerText()}`);
      const tiles = tilesOf(page);
      check((await tiles.count()) === 3, `tile count ${await tiles.count()}`);
      const ids = await tiles.evaluateAll((all) => all.map((t) => (t as HTMLElement).dataset.tile));
      check(ids[2] === "sub-c" && ids.slice(0, 2).sort().join() === "sub-a,sub-b", `tile order ${ids}`);
      for (const i of [0, 1, 2]) {
        const t = tiles.nth(i);
        check((await t.locator("svg[data-status]").count()) >= 1, `tile ${i} has no status icon`);
        check((await t.locator('[data-row="meta"]').count()) === 1, `tile ${i} has no meta row`);
        const text = await t.innerText();
        check(/Sub card [ABC]/.test(text) && /Why of [ABC]\./.test(text), `tile ${i} lacks title or why: ${text}`);
      }
      check((await tiles.nth(0).locator('[data-tag="proposed"]').count()) === 0 && (await tiles.nth(1).locator('[data-tag="proposed"]').count()) === 0, "a real tile has the badge");
      check((await tiles.nth(2).locator('[data-tag="proposed"]').innerText()).trim() === "proposed", "the proposed tile has no badge");
      const border = await rgbOf(page, await style(tiles.nth(2), "border-top-color"));
      check(blueish(border), `proposed tile border is not blue: ${border}`);
      const realBorder = await rgbOf(page, await style(tiles.nth(0), "border-top-color"));
      check(!blueish(realBorder), `a real tile border is blue: ${realBorder}`);
    };
    await page.goto(`${url}/map/retry`);
    await hero();
    await page.reload();
    await hero();
  } else if (scenario === "21.2") {
    decide("base", "Base decision", "what");
    decide("user", "A card that uses the base", "what");
    sh(["link", "user", "base", "--type", "depends_on", "--why", "user takes base"]);
    sh(["reopen", "base", "--reason", "invalidated", "--why", "It was wrong."]);
    real("other", "Other card", "what");
    sh(["add", "other:opt0", "--kind", "option", "--title", "Another way", "--why_not", "It lost."]);
    sh(["accept", "other:opt0", "--actor", "you"]);
    sh(["link", "other:opt0", "other", "--type", "alternative_to"]);
    await page.goto(`${url}/map/${encodeURIComponent("other:opt0")}`);
    const hero = page.locator('[data-hero="other:opt0"]');
    await hero.waitFor({ timeout: T });
    check((await hero.locator('[data-tag="kind"]').innerText()).trim() === "option", "the option hero has no kind option");
    check((await hero.locator("h1, h2, h3").first().innerText()).trim() === "Another way", "the option hero has no title");
    await page.goto(`${url}/map/user`);
    const h = page.locator('[data-hero="user"]');
    await h.waitFor({ timeout: T });
    check((await h.locator('[data-row="tags"]').innerText()).includes("stale"), "the tag row lacks the word stale");
    check((await h.locator('[data-tag="stale"]').innerText()).trim() === "stale", "no stale tag");
    check((await h.locator("svg[data-status]").count()) >= 1, "the status icon is gone");
    const bg = await rgbOf(page, await style(h, "background-color"));
    const bd = await rgbOf(page, await style(h, "border-top-color"));
    check(reddish(bg) || reddish(bd), `the card box is not red: background ${bg}, border ${bd}`);
  } else if (scenario === "21.3") {
    const seenAt = async (path: string) => {
      const res = await page.goto(`${url}${path}`);
      const html = (await res?.text()) ?? "";
      const text = html.replace(/<(script|style)[\s\S]*?<\/\1>/g, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
      return { status: res?.status(), text };
    };
    const a = await seenAt("/map/no-such-card");
    check(/not found/i.test(a.text), `no not-found page: ${a.text}`);
    check(/card.*not in the map|not in the map/i.test(a.text), `the page does not say the card is not in the map: "${a.text}"`);
    real("real-card", "A real card", "what");
    const c = await seenAt("/map/real-card/extra");
    check(/not found/i.test(c.text), `no not-found page for an extra path part: ${c.text}`);
    check(/not in the map/i.test(c.text), `the page for an extra path part does not say not in the map: "${c.text}"`);
  } else if (scenario === "21.4") {
    decide("retry", "Retry a failed payment once", "what");
    real("sub-a", "Sub card A", "retry");
    real("sub-b", "Sub card B", "retry");
    await page.goto(`${url}/map/retry`);
    await page.locator('[data-hero="retry"]').waitFor({ timeout: T });
    await marker(page);
    const problems: string[] = [];
    // A running stream: the chat pane holds text that is still growing.
    const pane = page.locator('[data-pane="right"]');
    const stream = async () => (await pane.innerText()).trim();
    const s0 = await stream();
    if (s0 === "") problems.push("the chat pane shows no stream at the first card");
    await page.locator('[data-tile="sub-a"]').click();
    try {
      await page.locator('[data-hero="sub-a"]').waitFor({ timeout: T });
    } catch {
      problems.push(`the click did not show the sub-card; address ${page.url()}`);
    }
    if (page.url() !== `${url}/map/sub-a`) problems.push(`address after click: ${page.url()}`);
    if (!(await kept(page))) problems.push("the click loaded a page");
    if ((await stream()) === "") problems.push("no chat stream after the click");
    await page.goBack();
    try {
      await page.locator('[data-hero="retry"]').waitFor({ timeout: T });
    } catch {
      problems.push("Back did not show the first card");
    }
    if (page.url() !== `${url}/map/retry`) problems.push(`address after Back: ${page.url()}`);
    if (!(await kept(page))) problems.push("Back loaded a page");
    if ((await stream()) === "") problems.push("no chat stream after Back");
    const before = page.url();
    const opened = await Promise.all([context.waitForEvent("page", { timeout: 5000 }), page.locator('[data-tile="sub-b"]').click({ modifiers: ["ControlOrMeta"] })])
      .then(([p]) => p)
      .catch(() => undefined);
    if (!opened) problems.push("command-click opened no new tab");
    else {
      await opened.waitForLoadState();
      if (opened.url() !== `${url}/map/sub-b`) problems.push(`new tab address: ${opened.url()}`);
    }
    if (page.url() !== before) problems.push("the current page changed on command-click");
    if (!(await kept(page))) problems.push("the current page loaded on command-click");
    console.log(`problems: ${JSON.stringify(problems)}`);
    if (problems.length > 0) throw new Error(`FAIL: ${problems.join("; ")}`);
  } else if (scenario === "21.5") {
    decide("retry", "Retry a failed payment once", "what");
    real("sub-a", "Sub card A", "retry");
    real("sub-b", "Sub card B", "retry");
    await page.goto(`${url}/map/retry`);
    await tilesOf(page).first().waitFor({ timeout: T });
    check((await tilesOf(page).count()) === 2, "the page does not show two tiles");
    await marker(page);
    sh(["add", "sub-c", "--title", "Sub card C", "--why", "Why C.", "--parent", "retry"]);
    sh(["accept", "sub-c", "--actor", "you"]);
    await page.waitForFunction(() => document.querySelectorAll('[data-section="subcards"] [data-tile]').length === 3, null, { timeout: T });
    check(await kept(page), "the page reloaded");
    // Stop the server, add a card while it is down, start it again on the same port.
    const port = new URL(url).port;
    await stopServer();
    sh(["add", "sub-d", "--title", "Sub card D", "--why", "Why D.", "--parent", "retry"]);
    sh(["accept", "sub-d", "--actor", "you"]);
    await killCore();
    await startServer(port);
    await page.waitForFunction(() => document.querySelector('[data-tile="sub-d"]') !== null, null, { timeout: 20000 });
    check((await tilesOf(page).count()) === 4, `tiles after restart: ${await tilesOf(page).count()}`);
    check(await kept(page), "the page reloaded after the restart");
  } else throw new Error(`unknown scenario ${scenario}`);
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
