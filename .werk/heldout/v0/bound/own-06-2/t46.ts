// v0/46 browser steps: a real server on a copy of the base project, Playwright.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { chromium } from "@playwright/test";

const root = process.env.WERK_ROOT as string;
const work = process.env.WERK_WORK as string;
const scenario = process.argv[2] as string;
const here = `${root}/.werk-heldout`;
const main = `${root}/server/cli/main.ts`;
const dir = mkdtempSync(join(tmpdir(), "t46-"));
const env = {
  ...process.env,
  PATH: [`${here}/t46-bin`, ...(process.env.PATH ?? "").split(delimiter)].join(delimiter),
  WERK_T46_DIR: dir,
};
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

// The map: how and what hold the cards; the steps name `how`, `retry`, `root` and `how:opt1`.
const mk = (id: string, ...rest: string[]) => {
  werk("add", id, "--title", `Card ${id}`, "--why", `Why of ${id}.`, ...rest);
  werk("accept", id, "--actor", "you");
};
if (scenario === "46.3") {
  mk("root", "--parent", "what");
  mk("retry", "--parent", "how", "--body", "Retry follows the rule in #root.");
}
if (scenario === "46.4") {
  werk("add", "how:opt1", "--kind", "option", "--title", "Option one of how", "--why_not", "It loses");
  werk("accept", "how:opt1", "--actor", "you");
}

const port = await freePort();
const base = `http://127.0.0.1:${port}`;
const browser = await chromium.launch();
let failure: unknown;
try {
  await startServer(port);
  const context = await browser.newContext({ viewport: { width: 1200, height: 800 } });
  const page = await context.newPage();
  const h1 = () => page.getByRole("heading", { level: 1 });
  const marker = () => page.evaluate(() => (window as unknown as { marker?: string }).marker);
  const path = () => new URL(page.url()).pathname;

  if (scenario === "46.1") {
    await page.goto(`${base}/map`);
    await page.locator('[data-view="home"]').waitFor({ timeout: T });
    check(path() === "/map", `path ${path()}`);
    await page.goto(`${base}/map/how`);
    await h1().waitFor({ timeout: T });
    check(path() === "/map/how", `path ${path()}`);
    check(
      (await page.locator('[data-view="home"]').count()) === 0,
      "the home shows on the how address",
    );
    const crumbs = page.locator('[data-part="crumbs"] nav > *:not([aria-hidden])');
    await page.locator('[data-part="scope-card"]').waitFor({ timeout: T });
    const texts = (await crumbs.allTextContents()).map((s) => s.trim()).filter(Boolean);
    check(/^home$/i.test(texts[0] ?? ""), `first crumb: ${JSON.stringify(texts)}`);
    const title = werk("show", "how");
    const last = ((await page.locator('[data-part="scope-card"]').textContent()) ?? "").trim();
    check(
      title.includes(last) && last !== "",
      `last crumb ${JSON.stringify(last)} is not how: ${title.split("\n")[0]}`,
    );
    check(texts.at(-1) === last, `crumbs: ${JSON.stringify(texts)}`);
    check(
      ((await h1().textContent()) ?? "").includes(last),
      `heading ${await h1().textContent()} vs ${last}`,
    );
  } else if (scenario === "46.2") {
    for (const p of ["/v/map/how", "/map/how/extra"]) {
      const res = await page.goto(`${base}${p}`);
      await page.waitForLoadState("networkidle");
      const body = ((await page.locator("body").innerText()) ?? "").toLowerCase();
      check(res?.status() === 404, `${p} status ${res?.status()}`);
      check(/not found/.test(body), `${p} shows no not-found page: ${body.slice(0, 200)}`);
    }
  } else if (scenario === "46.3") {
    await page.goto(`${base}/map/retry`);
    await h1().waitFor({ timeout: T });
    const composer = page.getByRole("textbox", { name: "Message" });
    await composer.waitFor({ timeout: T });
    await composer.pressSequentially("hello agent");
    await composer.press("Enter");
    await page.locator('[data-part="pulse"].animate-pulse').waitFor({ state: "attached", timeout: T });
    await page.locator('[data-part="message"]', { hasText: "hello agent" }).first().waitFor({ timeout: T });
    await page.locator('[data-part="tools-line"]').first().waitFor({ timeout: T });
    await page.evaluate(() => {
      (window as unknown as { marker: string }).marker = "same-document";
    });
    const link = page.locator("a.ref", { hasText: "#root" }).first();
    await link.waitFor({ timeout: T });
    await link.click();
    await page.waitForURL(/\/map\/root$/, { timeout: T });
    await h1().filter({ hasText: "Card root" }).waitFor({ timeout: T });
    check(path() === "/map/root", `path ${path()}`);
    check((await marker()) === "same-document", "the page reloaded on the link");
    check((await page.locator('[data-part="pulse"].animate-pulse').count()) === 1, "the stream stopped");
    check(
      (await page.locator('[data-part="message"]', { hasText: "hello agent" }).count()) === 1,
      "the chat log lost its message",
    );
    check((await page.locator('[data-part="tools-line"]').count()) === 1, "the stream line is gone");
    await page.goBack();
    await page.waitForURL(/\/map\/retry$/, { timeout: T });
    await h1().filter({ hasText: "Card retry" }).waitFor({ timeout: T });
    check(path() === "/map/retry", `path ${path()}`);
    check((await marker()) === "same-document", "Back reloaded the page");
    check((await page.locator('[data-part="pulse"].animate-pulse').count()) === 1, "the stream stopped after Back");
  } else if (scenario === "46.4") {
    await page.goto(`${base}/map/how`);
    await h1().waitFor({ timeout: T });
    const box = page.getByRole("combobox", { name: "Search the map" });
    await box.fill("how:opt1");
    const hit = page.getByRole("option").first();
    await hit.waitFor({ timeout: T });
    await hit.click();
    await page.waitForURL(/opt1/, { timeout: T });
    check(page.url().endsWith("/map/how%3Aopt1"), `url ${page.url()}`);
    const shown = async () => {
      const body = await page.locator("body").innerText();
      check(body.includes("Option one of how"), `option page not shown: ${body.slice(0, 300)}`);
      check(!/not found/i.test(body), "the not-found page shows");
    };
    await page.getByText("Option one of how").first().waitFor({ timeout: T });
    await shown();
    await page.reload();
    await page.getByText("Option one of how").first().waitFor({ timeout: T });
    check(page.url().endsWith("/map/how%3Aopt1"), `url after reload ${page.url()}`);
    await shown();
  } else if (scenario === "46.5") {
    await page.goto(`${base}/map/how`);
    await h1().waitFor({ timeout: T });
    await page.addInitScript(() => {
      new MutationObserver(() => {
        if (document.querySelector('[data-view="home"]')) {
          (window as unknown as { homeDrawn: boolean }).homeDrawn = true;
        }
      }).observe(document, { childList: true, subtree: true });
    });
    await page.goto(`${base}/map`);
    await page.waitForLoadState("networkidle");
    await h1().or(page.locator('[data-view="home"]')).first().waitFor({ timeout: T });
    check(path() === "/map/how", `the address is ${path()}, the how card did not open`);
    const drawn = await page.evaluate(
      () => (window as unknown as { homeDrawn?: boolean }).homeDrawn,
    );
    check(drawn === undefined, "the home showed before the card");
  } else if (scenario === "46.6") {
    await page.goto(`${base}/map`);
    await page.locator('[data-view="home"]').waitFor({ timeout: T });
    check(path() === "/map", `path ${path()}`);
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
