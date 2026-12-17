// v0/50 steps: the empty, loading, failed and chat states, in a real browser on a copy of the base project.
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Page } from "@playwright/test";
import { check, fakeEnv, freePort, root, run, scratch, startServer, until, werkRun, work, writeScript, type Server } from "./b_common";

const scenario = process.argv[2] as string;
const ok = (...args: string[]): string => {
  const r = werkRun(undefined, work, ...args);
  if (r.code !== 0) throw new Error(`FAIL: werk ${args.join(" ")} exit ${r.code}: ${r.out}${r.err}`);
  return r.out;
};
const card = (id: string, title: string, parent = "what") => {
  ok("add", id, "--title", title, "--why", `Why of ${id}.`, "--parent", parent);
  ok("accept", id, "--actor", "you");
};
const dir = scratch("werk-t50-");
const script = join(dir, "script.json");
const shots = join(dir, "shots");
mkdirSync(shots);
let server: Server | undefined;
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
const view = { width: 1200, height: 900 };
async function start(script_ = script) {
  server = await startServer(fakeEnv(script_));
  browser = await chromium.launch();
  return browser.newPage({ viewport: view });
}
async function shoot(page: Page, name: string) {
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.screenshot({ path: join(shots, `${name}-${scheme}.png`) });
    check(existsSync(join(shots, `${name}-${scheme}.png`)), `screenshot ${name} ${scheme}`);
  }
  await page.emulateMedia({ colorScheme: "light" });
}
const text = (page: Page, sel: string) => page.locator(sel).first().innerText();

await run(
  async () => {
    if (scenario === "50.1") {
      writeScript(script, {});
      const page = await start();
      await page.goto(`${server?.base}/map`);
      const what = page.locator('[data-root="what"]');
      const how = page.locator('[data-root="how"]');
      await what.waitFor({ timeout: 15000 });
      const whatText = await what.innerText();
      const shown = ok("show", "what");
      const title = /^#what (.*)$/m.exec(shown)?.[1] as string;
      check(whatText.includes(title), `what column lacks its title: ${whatText}`);
      check((await what.locator("h1, h2, [role=heading]").count()) >= 1, "what column has no heading");
      check(/Every requirement sits under this card/.test(whatText), `what column lacks its why: ${whatText}`);
      const howText = await how.innerText();
      const empty = how.locator('[data-part="empty-children"]');
      check((await empty.count()) === 1, `how column has no empty state: ${howText}`);
      const msg = await empty.innerText();
      check(/ask|add|chat/i.test(msg) && msg.trim().length > 20, `empty state says nothing to do: ${msg}`);
      check((await how.boundingBox())!.height > 50, "how column is blank");
    } else if (scenario === "50.2") {
      card("checkout", "Checkout retries");
      card("retry-delay", "The retry waits two seconds", "checkout");
      writeScript(script, {});
      const page = await start();
      let release: (() => void) | undefined;
      const held = new Promise<void>((r) => {
        release = r;
      });
      await page.route("**/api/card/checkout", async (route) => {
        await held;
        return route.continue();
      });
      await page.goto(`${server?.base}/map/checkout`);
      const loading = page.locator('[data-view="loading"]');
      await loading.waitFor({ timeout: 15000 });
      check((await loading.locator('[data-part="skeleton-hero"]').count()) === 1, "no hero placeholder");
      check((await loading.locator('[data-part="skeleton-tiles"]').count()) === 1, "no tile placeholder");
      check((await page.locator('[data-view="card"]').count()) === 0, "the card page shows while held");
      release?.();
      await page.locator('[data-view="card"][data-card="checkout"]').waitFor({ timeout: 15000 });
      check((await loading.count()) === 0, "the placeholder stays");
      check((await page.locator('[data-view="card"]').innerText()).includes("Checkout retries"), "card page lacks its title");
      await page.goto(`${server?.base}/map/no-such-card`);
      await page.getByRole("heading", { name: /not found/i }).waitFor({ timeout: 15000 });
      check(/Card not found/i.test(await page.locator("body").innerText()), "no not-found text");
      const res = await page.goto(`${server?.base}/map/checkout/extra`);
      const body = await page.locator("body").innerText();
      check(/not found/i.test(body) || res?.status() === 404, `extra path part: ${res?.status()} ${body}`);
      check(/not found/i.test(body), `extra path part shows no not-found message: ${body}`);
    } else if (scenario === "50.3") {
      card("checkout", "Checkout retries");
      writeScript(script, {});
      const port = await freePort();
      const env = fakeEnv(script);
      const spawn = async () => {
        const proc = Bun.spawn([process.execPath, `${root}/server/cli/main.ts`, "serve", "--dev", "--port", String(port)], { cwd: work, stdout: "pipe", stderr: "pipe", env });
        await until(async () => {
          try {
            return (await fetch(`http://127.0.0.1:${port}/api/status`)).ok;
          } catch {
            return false;
          }
        }, "the server", 20000);
        return proc;
      };
      let proc = await spawn();
      browser = await chromium.launch();
      const page = await browser.newPage({ viewport: view });
      try {
        await page.goto(`http://127.0.0.1:${port}/map/checkout`);
        await page.locator('[data-view="card"][data-card="checkout"]').waitFor({ timeout: 15000 });
        await page.evaluate(() => { (window as unknown as { __kept: number }).__kept = 1; });
        proc.kill("SIGKILL");
        await proc.exited;
        const offline = page.locator('[data-part="offline"]');
        await offline.waitFor({ timeout: 20000 });
        check(/reconnects on its own/.test(await offline.innerText()), `failed state text: ${await offline.innerText()}`);
        proc = await spawn();
        await offline.waitFor({ state: "detached", timeout: 30000 });
        await page.locator('[data-view="card"][data-card="checkout"]').waitFor({ timeout: 15000 });
        check((await text(page, '[data-view="card"]')).includes("Checkout retries"), "the card is not redrawn");
      } finally {
        proc.kill("SIGKILL");
      }
    } else if (scenario === "50.4") {
      writeScript(script, { chat: { replies: [[]] } });
      const page = await start();
      await page.goto(`${server?.base}/map`);
      const empty = page.locator('[data-part="chat-empty"]');
      await empty.waitFor({ timeout: 15000 });
      check(/A message goes to the agent/i.test(await empty.innerText()), `chat empty state: ${await empty.innerText()}`);
      await page.route("**/api/chat/send", (route) => route.continue({ headers: { ...route.request().headers(), "x-werk-token": "" } }));
      const composer = page.getByRole("textbox", { name: "Message" });
      await composer.fill("Summarise the open cards");
      await composer.press("Enter");
      await page.locator('[data-part="error"]').waitFor({ timeout: 15000 });
      check((await composer.inputValue()) === "Summarise the open cards", `composer: ${await composer.inputValue()}`);
      check((await page.locator('[data-part="message"]').count()) === 0, "the message stays in the thread");
      check((await page.locator('[data-part="error"]').innerText()).trim().length > 0, "the error is empty");
    } else if (scenario === "50.5") {
      const msg = (n: string, t: string) => ({ event: { type: "assistant", session_id: "s50", message: { id: n, content: [{ type: "text", text: t }] } } });
      writeScript(script, {
        chat: {
          replies: [[
            { event: { type: "stream_event", session_id: "s50", event: { type: "message_start", message: { id: "m1", usage: { output_tokens: 3 } } } } },
            { event: { type: "stream_event", session_id: "s50", event: { type: "message_delta", usage: { output_tokens: 12 } } } },
            { run: { command: "sleep 12" } },
            msg("m1", "Done"),
            { event: { type: "result", session_id: "s50", is_error: false, duration_ms: 1000, total_cost_usd: 0.01 } },
          ]],
        },
      });
      card("checkout", "Checkout retries");
      const page = await start();
      await page.goto(`${server?.base}/map/checkout`);
      const composer = page.getByRole("textbox", { name: "Message" });
      await composer.waitFor({ timeout: 15000 });
      const structure = async () =>
        page.evaluate(() => {
          const parts = [...document.querySelectorAll("[data-part],[data-view],[data-row],[data-root]")].map((e) => {
            const r = e.getBoundingClientRect();
            return `${e.getAttribute("data-part") ?? e.getAttribute("data-view") ?? e.getAttribute("data-row") ?? e.getAttribute("data-root")}:${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)}`;
          });
          return parts.filter((p) => !/^(state|dot|pulse)/.test(p));
        });
      await page.emulateMedia({ colorScheme: "light" });
      await composer.fill("Go on");
      await composer.press("Enter");
      await page.waitForFunction(() => /(thinking|running a tool|writing) · \d+s · \d+ tokens/.test(document.querySelector('[data-part="state"]')?.textContent ?? ""), null, { timeout: 10000 });
      const pulse = page.locator('[data-part="pulse"]');
      check((await pulse.count()) === 1 && (await pulse.getAttribute("data-mode")) !== "still", `pulse: ${await pulse.getAttribute("data-mode")}`);
      const stateText = (await text(page, '[data-part="state"]')).trim();
      check(/^(thinking|running a tool|writing) · \d+s · \d+ tokens$/.test(stateText), `state row: ${stateText}`);
      const light = await structure();
      await shoot(page, "chat-running");
      await page.emulateMedia({ colorScheme: "dark" });
      const dark = await structure();
      check(JSON.stringify(light) === JSON.stringify(dark), `structure differs between themes:\n${JSON.stringify(light)}\n${JSON.stringify(dark)}`);
      check(/\d+s · \d+ tokens/.test((await text(page, '[data-part="state"]')).trim()), "dark state row");
      for (const n of ["chat-running-light.png", "chat-running-dark.png"]) check(existsSync(join(shots, n)), n);
    } else throw new Error(`unknown scenario ${scenario}`);
  },
  async () => {
    await browser?.close();
    await server?.stop();
  },
);
