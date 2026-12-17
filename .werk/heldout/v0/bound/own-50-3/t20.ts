// v0/20 browser steps: a real server on a copy of the base project, driven with Playwright.

import { chromium, type Page } from "@playwright/test";

const root = process.env.WERK_ROOT as string;
const main = `${root}/server/cli/main.ts`;
const scenario = process.argv[2];
const spawnEnv = { ...process.env };

async function werk(...args: string[]): Promise<void> {
  const p = Bun.spawn([process.execPath, main, ...args], {
    stdout: "pipe",
    stderr: "pipe",
    env: spawnEnv,
  });
  const [o, e] = [await new Response(p.stdout).text(), await new Response(p.stderr).text()];
  if ((await p.exited) !== 0) throw new Error(`werk ${args.join(" ")} failed: ${o}${e}`);
}
async function card(id: string, title: string, parent: string): Promise<void> {
  await werk(
    "add",
    id,
    "--title",
    title,
    "--why",
    `Why of ${id}.`,
    "--body",
    `Body of ${id}.`,
    "--parent",
    parent,
  );
  await werk("accept", id, "--actor", "you");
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
      const r = await fetch(`http://127.0.0.1:${port}/api/status`);
      if (r.ok) return;
    } catch {}
    await Bun.sleep(100);
  }
  throw new Error("the server did not start");
}
async function stopServer(): Promise<void> {
  server?.kill();
  await server?.exited;
  server = undefined;
}
function check(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`FAIL: ${msg}`);
}
const text = (page: Page, sel: string) => page.locator(sel).innerText();

async function seed(): Promise<void> {
  await card("w1", "Requirement one", "what");
  await card("w2", "Requirement two", "what");
  await card("h1", "Build rule one", "how");
  await card("h2", "Build rule two", "how");
}

const port = await freePort();
const base = `http://127.0.0.1:${port}`;
const browser = await chromium.launch();
let failure: unknown;
try {
  await seed();
  await startServer(port);
  const page = await browser.newPage();
  const how = page.locator('[data-root="how"]');
  const what = page.locator('[data-root="what"]');

  if (scenario === "20.1") {
    await page.goto(`${base}/v/map`);
    await what.waitFor();
    const [a, b] = [await what.boundingBox(), await how.boundingBox()];
    check(a && b && Math.abs(a.y - b.y) < 2 && a.x < b.x, "what is left of how");
    const w = await what.innerText();
    const h = await how.innerText();
    for (const t of [
      "requirements",
      "Every requirement sits under this card",
      "Requirement one",
      "Requirement two",
    ])
      check(w.includes(t), `what column lacks ${t}: ${w}`);
    for (const t of [
      "build rules",
      "Every build rule sits under this card",
      "Build rule one",
      "Build rule two",
    ])
      check(h.includes(t), `how column lacks ${t}: ${h}`);
    const chat = page.locator('[data-slot="chat"]');
    check((await chat.count()) === 1, "chat slot exists");
    check((await chat.innerText()).trim() === "", "chat slot is empty");
    const cb = await chat.boundingBox();
    check(cb && b && cb.x >= b.x, "chat slot is on the right");
  } else if (scenario === "20.2") {
    await page.goto(`${base}/v/map`);
    await how.waitFor();
    await page.evaluate(() => ((window as any).marker = "same-document"));
    await how.getByRole("link").first().click();
    await page.waitForURL(/\/v\/map\/how$/);
    const view = page.locator('[data-slot="view"]');
    await view.getByRole("heading", { level: 1 }).waitFor();
    const t = await view.innerText();
    for (const s of [
      "build rules",
      "Every build rule sits under this card",
      "Build rule one",
      "Build rule two",
    ])
      check(t.includes(s), `card how lacks ${s}: ${t}`);
    check(
      (await page.evaluate(() => (window as any).marker)) === "same-document",
      "marker kept after click",
    );
    await page.goBack();
    await page.waitForURL(/\/v\/map$/);
    await what.waitFor();
    await how.waitFor();
    check(new URL(page.url()).pathname === "/v/map", "address is bare map address");
    check(
      (await page.evaluate(() => (window as any).marker)) === "same-document",
      "marker kept after Back",
    );
    await page.goForward();
    await page.waitForURL(/\/v\/map\/how$/);
    await page.locator('[data-view="card"]').waitFor();
    check((await text(page, '[data-slot="view"]')).includes("Build rule one"), "how shown again");
    check(
      (await page.evaluate(() => (window as any).marker)) === "same-document",
      "marker kept after Forward",
    );
  } else if (scenario === "20.3") {
    await page.goto(`${base}/v/map/no-such-card`);
    await page.locator('[data-view="not-found"]').waitFor();
    check(
      (await text(page, '[data-slot="view"]')).toLowerCase().includes("not found"),
      "page says not found",
    );
    check((await page.locator('[data-view="home"]').count()) === 0, "home not shown");
  } else if (scenario === "20.4") {
    await page.addInitScript(() => {
      if (!location.pathname.startsWith("/v/map") && location.pathname !== "/") return;
      new MutationObserver(() => {
        if (document.querySelector('[data-view="home"]')) sessionStorage.setItem("homeDrawn", "1");
      }).observe(document, { childList: true, subtree: true });
    });
    await page.goto(`${base}/v/map`);
    await how.getByRole("link").first().click();
    await page.waitForURL(/\/v\/map\/how$/);
    await page.locator('[data-view="card"]').waitFor();
    await page.evaluate(() => sessionStorage.removeItem("homeDrawn"));
    const stored = () => page.evaluate(() => JSON.stringify(Object.entries(localStorage)));
    check((await stored()).includes('"how"'), `how is stored: ${await stored()}`);
    await page.goto(`${base}/`);
    await page.locator('[data-view="card"]').waitFor();
    check(new URL(page.url()).pathname === "/v/map/how", `address is how: ${page.url()}`);
    check(
      (await text(page, '[data-slot="view"]')).includes("Build rule one"),
      "left pane shows how",
    );
    check(
      (await page.evaluate(() => sessionStorage.getItem("homeDrawn"))) === null,
      "home was drawn before how",
    );
    const before = await stored();
    await page.goto(`${base}/v/map/no-such-card`);
    await page.locator('[data-view="not-found"]').waitFor();
    await page.goto(`${base}/`);
    await page.locator('[data-view="card"]').waitFor();
    check(
      new URL(page.url()).pathname === "/v/map/how",
      `stored place is still how: ${page.url()}`,
    );
    check((await stored()) === before, `store unchanged: ${before} vs ${await stored()}`);
  } else if (scenario === "20.5") {
    await page.goto(`${base}/v/map/how`);
    await page.locator('[data-view="card"]').waitFor();
    const chatBefore = await page.locator('[data-slot="chat"]').innerHTML();
    await werk(
      "add",
      "h3",
      "--title",
      "Build rule three live",
      "--why",
      "w",
      "--body",
      "b",
      "--parent",
      "how",
    );
    await werk("accept", "h3", "--actor", "you");
    await page.getByText("Build rule three live").waitFor({ timeout: 10000 });
    check(new URL(page.url()).pathname === "/v/map/how", "address unchanged");
    check(
      (await page.locator('[data-slot="chat"]').innerHTML()) === chatBefore,
      "chat pane unchanged",
    );
    await stopServer();
    await werk(
      "add",
      "h4",
      "--title",
      "Build rule four down",
      "--why",
      "w",
      "--body",
      "b",
      "--parent",
      "how",
    );
    await werk("accept", "h4", "--actor", "you");
    await startServer(port);
    await page.reload();
    await page.getByText("Build rule four down").waitFor({ timeout: 10000 });
    check(
      (await text(page, '[data-slot="view"]')).includes("Build rule three live"),
      "earlier sub-card still listed",
    );
  } else throw new Error(`unknown scenario ${scenario}`);
  console.log(`ok ${scenario}`);
} catch (e) {
  failure = e;
} finally {
  await browser.close();
  await stopServer();
}
if (failure) {
  console.log(String((failure as Error).stack ?? failure));
  process.exit(1);
}
process.exit(0);
