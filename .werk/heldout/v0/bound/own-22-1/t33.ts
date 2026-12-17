// v0/33 browser steps: a real server on a copy of the base project, a held-out chat agent, Playwright.
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { chromium, type Page } from "@playwright/test";

const root = process.env.WERK_ROOT as string;
const work = process.env.WERK_WORK as string;
const scenario = process.argv[2] as string;
const here = `${root}/.werk-heldout`;
const main = `${root}/server/cli/main.ts`;
const dir = mkdtempSync(join(tmpdir(), "t33-"));
const env = {
  ...process.env,
  PATH: [`${here}/t33-bin`, ...(process.env.PATH ?? "").split(delimiter)].join(delimiter),
  WERK_T33_DIR: dir,
  ...(scenario === "33.2" ? { WERK_T33_HOLD: "1" } : {}),
};
const T = 10000;
const SONNET = "claude-sonnet-5-5[1m]";
const OPUS = "claude-opus-5-5";

type Rec = { type: string; launch: number; args?: string[]; text?: string };
const records = (): Rec[] =>
  existsSync(`${dir}/launches.jsonl`)
    ? readFileSync(`${dir}/launches.jsonl`, "utf8")
        .split("\n")
        .filter((l) => l.trim() !== "")
        .map((l) => JSON.parse(l) as Rec)
    : [];
const launches = () => records().filter((r) => r.type === "launch");
const stops = () => records().filter((r) => r.type === "stop");
const waitFor = async (what: string, ok: () => boolean) => {
  for (let i = 0; i < 100 && !ok(); i++) await Bun.sleep(100);
  check(ok(), what);
};
const arg = (a: Rec | undefined, name: string) => a?.args?.[(a.args?.indexOf(name) ?? -2) + 1];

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
async function send(page: Page, text: string) {
  const composer = page.getByRole("textbox", { name: "Message" });
  await composer.fill(text);
  await composer.press("Enter");
}
const header = (page: Page) => page.locator('[data-row="chat-header"]');
const modelSel = (page: Page) => header(page).getByLabel("Model");
const effortSel = (page: Page) => header(page).getByLabel("Effort");
const pie = (page: Page) => header(page).locator('[data-part="context-pie"]');
const reply = (page: Page) => page.locator('[data-part="reply"]', { hasText: "Hi back" });
const open = async (page: Page, base: string) => {
  await page.goto(`${base}/v/map/what`);
  await page.getByRole("textbox", { name: "Message" }).waitFor();
};

const port = await freePort();
const base = `http://127.0.0.1:${port}`;
const browser = await chromium.launch();
let failure: unknown;
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  await startServer(port);
  await open(page, base);

  if (scenario === "33.1") {
    check(
      (await modelSel(page).inputValue()) === "sonnet-advisor",
      "default is Sonnet with the advisor",
    );
    check((await effortSel(page).inputValue()) === "high", "default effort is high");
    await send(page, "Hello");
    await reply(page).first().waitFor({ timeout: T });
    await waitFor("one launch", () => launches().length === 1);
    check(
      arg(launches()[0], "--model") === SONNET && arg(launches()[0], "--effort") === "high",
      `launch 1 args: ${launches()[0]?.args}`,
    );
    check(launches()[0]?.args?.includes("--settings"), "launch 1 has the advisor setting");
    await effortSel(page).and(page.locator(":enabled")).waitFor({ timeout: T });
    await modelSel(page).selectOption("opus");
    await waitFor("a second launch", () => launches().length === 2);
    const [, b] = launches();
    check(
      stops().some((s) => s.launch === 1),
      `the first agent was stopped: ${JSON.stringify(records())}`,
    );
    check(arg(b, "--resume") === "t33-session", `same session: ${b?.args}`);
    check(arg(b, "--model") === OPUS, `Opus model id: ${b?.args}`);
    check(arg(b, "--effort") === "medium", `effort medium: ${b?.args}`);
    check(!b?.args?.includes("--settings"), "no advisor with Opus alone");
    check((await effortSel(page).inputValue()) === "medium", "the effort selector shows medium");
    check((await modelSel(page).inputValue()) === "opus", "the model selector shows Opus");
    check(
      (await page.locator('[data-part="message"]', { hasText: "Hello" }).count()) === 1,
      "the message stays",
    );
    const turns = await page
      .locator("[data-turn]")
      .evaluateAll((e) => e.map((x) => (x as HTMLElement).innerText));
    check((await reply(page).count()) >= 1, `the reply stays: ${JSON.stringify(turns)}`);
  } else if (scenario === "33.2") {
    await send(page, "Work on it");
    await page.getByText("Working on it").waitFor({ timeout: T });
    check(await modelSel(page).isDisabled(), "model selector disabled");
    check(await effortSel(page).isDisabled(), "effort selector disabled");
    const res = await fetch(`${base}/api/chat/settings`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: OPUS, advisor: "" }),
    });
    check(
      res.status >= 400 && res.status < 500,
      `the server refuses: ${res.status} ${await res.text()}`,
    );
    await Bun.sleep(500);
    check(
      launches().length === 1 && stops().length === 0,
      `agent keeps running: ${JSON.stringify(records())}`,
    );
    const stored = (await (await fetch(`${base}/api/chat`)).json()) as {
      settings: { model: string };
    };
    check(stored.settings.model === SONNET, `same model: ${stored.settings.model}`);
    writeFileSync(`${dir}/release`, "");
    await reply(page).first().waitFor({ timeout: T });
    await page.locator('[data-part="turn-end"]').waitFor({ timeout: T });
    check(launches().length === 1 && stops().length === 0, "still one agent after the reply");
    await page.waitForFunction(
      () =>
        !(
          document.querySelector(
            '[data-row="chat-header"] select[aria-label="Model"]',
          ) as HTMLSelectElement
        ).disabled,
      undefined,
      { timeout: T },
    );
    check(await modelSel(page).isEnabled(), "model selector enabled");
    check(await effortSel(page).isEnabled(), "effort selector enabled");
  } else if (scenario === "33.3") {
    await send(page, "Hello");
    await reply(page).first().waitFor({ timeout: T });
    await page.locator('[data-part="turn-end"]').waitFor({ timeout: T });
    await page.waitForFunction(
      () =>
        document.querySelector('[data-part="context-pie"]')?.getAttribute("data-percent") === "35",
      undefined,
      { timeout: T },
    );
    check((await pie(page).getAttribute("data-percent")) === "35", "35%");
    check((await pie(page).getAttribute("data-color")) === "yellow", "yellow");
    const bg = await pie(page).evaluate((el) => getComputedStyle(el).backgroundImage);
    check(/234, 179, 8|eab308/i.test(bg), `yellow fill drawn: ${bg}`);
    await pie(page).click();
    const pop = page.locator('[data-part="context-popover"]');
    await pop.waitFor({ timeout: T });
    check((await pop.innerText()).includes("35%"), `popover shows 35%: ${await pop.innerText()}`);
    check(
      (await pop.getByRole("button", { name: "Clear context" }).count()) === 1,
      "Clear context button",
    );
  } else if (scenario === "33.4") {
    const second = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    await effortSel(page).selectOption("low");
    await send(page, "First");
    await reply(page).first().waitFor({ timeout: T });
    await page.locator('[data-part="turn-end"]').waitFor({ timeout: T });
    await send(page, "Second");
    await page.waitForFunction(
      () => document.querySelectorAll('[data-part="reply"]').length >= 2,
      undefined,
      { timeout: T },
    );
    await page.waitForFunction(
      () => document.querySelectorAll('[data-part="turn-end"]').length >= 2,
      undefined,
      { timeout: T },
    );
    // The second page opens on the conversation that already has its messages.
    await open(second, base);
    await second.waitForFunction(
      () => document.querySelectorAll('[data-part="message"]').length >= 2,
      undefined,
      { timeout: T },
    );
    check(existsSync(`${work}/.werk/chat/chat.session`), "a session is stored");
    const logBefore = readFileSync(`${work}/.werk/chat/chat.jsonl`, "utf8");
    check(
      logBefore.includes("First") && logBefore.includes("Second"),
      "the log holds the messages",
    );
    await pie(page).click();
    await page.getByRole("button", { name: "Clear context" }).click();
    for (const p of [page, second]) {
      await p.waitForFunction(
        () => document.querySelectorAll('[data-part="message"], [data-part="reply"]').length === 0,
        undefined,
        { timeout: T },
      );
    }
    await pie(page).and(page.locator('[data-percent="0"]')).waitFor({ timeout: T });
    await pie(second).and(second.locator('[data-percent="0"]')).waitFor({ timeout: T });
    for (const p of [page, second]) {
      check((await effortSel(p).inputValue()) === "low", "effort stays low");
      check((await modelSel(p).inputValue()) === "sonnet-advisor", "model stays");
    }
    check(!existsSync(`${work}/.werk/chat/chat.session`), "the stored session is gone");
    await send(page, "Third");
    await reply(page).first().waitFor({ timeout: T });
    const last = launches().at(-1);
    check(
      launches().length >= 2 && last?.args && !last.args.includes("--resume"),
      `new agent has no session: ${JSON.stringify(launches())}`,
    );
    check(arg(last, "--effort") === "low", "new agent effort low");
    const logAfter = readFileSync(`${work}/.werk/chat/chat.jsonl`, "utf8");
    check(
      logAfter.includes("First") &&
        logAfter.includes("Second") &&
        logAfter.startsWith(logBefore.slice(0, 200)),
      "the old log lines stay",
    );
  } else if (scenario === "33.5") {
    await modelSel(page).selectOption("opus");
    await effortSel(page).selectOption("max");
    await send(page, "Hello");
    await reply(page).first().waitFor({ timeout: T });
    await page.waitForFunction(
      () =>
        document.querySelector('[data-part="context-pie"]')?.getAttribute("data-percent") === "35",
      undefined,
      { timeout: T },
    );
    const before = launches().length;
    server?.kill("SIGTERM");
    await server?.exited;
    await startServer(port);
    const fresh = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    await open(fresh, base);
    await waitFor("selectors read", () => true);
    await fresh.waitForFunction(
      () =>
        document.querySelector('[data-part="context-pie"]')?.getAttribute("data-percent") === "35",
      undefined,
      { timeout: T },
    );
    check((await modelSel(fresh).inputValue()) === "opus", "model selector shows Opus alone");
    check((await effortSel(fresh).inputValue()) === "max", "effort selector shows max");
    check((await pie(fresh).getAttribute("data-percent")) === "35", "pie 35%");
    check((await pie(fresh).getAttribute("data-color")) === "yellow", "pie yellow");
    await Bun.sleep(500);
    check(
      launches().length === before,
      `no new launch with no message: ${before} -> ${launches().length}`,
    );
  } else throw new Error(`unknown scenario ${scenario}`);
  console.log(`ok ${scenario}`);
} catch (e) {
  failure = e;
} finally {
  await browser.close();
  server?.kill();
}
if (failure) {
  console.log(String((failure as Error).stack ?? failure));
  process.exit(1);
}
process.exit(0);
