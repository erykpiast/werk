// v0/25 browser steps: a real server on a copy of the base project, a held-out chat agent, Playwright.
import { appendFileSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { chromium, type Page } from "@playwright/test";

const root = process.env.WERK_ROOT as string;
const scenario = process.argv[2] as string;
const here = `${root}/.werk-heldout`;
// 25.5 edits a client file, which may not happen in the checkout. It runs the copy's own tracked code.
const main = `${scenario === "25.5" ? process.cwd() : root}/server/cli/main.ts`;
const gate = mkdtempSync(join(tmpdir(), "t25-gate-"));
const scenarioName: Record<string, string> = {
  "25.1": "fence",
  "25.2": "queue",
  "25.3": "hold",
  "25.4": "plain",
  "25.5": "plain",
};
const env = {
  ...process.env,
  PATH: [`${here}/t25-bin`, ...(process.env.PATH ?? "").split(delimiter)].join(delimiter),
  WERK_T25_SCENARIO: scenarioName[scenario] ?? "plain",
  WERK_T25_GATE: gate,
};
const open = (name: string) => writeFileSync(join(gate, name), "");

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
const T = 10000;

async function send(page: Page, text: string) {
  const composer = page.getByRole("textbox", { name: "Message" });
  await composer.fill(text);
  await composer.press("Enter");
}
const atBottom = (page: Page) =>
  page.locator('[data-part="chat-log"]').evaluate((e) => e.scrollHeight - e.scrollTop - e.clientHeight <= 4);
const top = (page: Page) => page.locator('[data-part="chat-log"]').evaluate((e) => e.scrollTop);

const port = await freePort();
const base = `http://127.0.0.1:${port}`;
const browser = await chromium.launch();
let failure: unknown;
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 700 } });
  const composer = page.getByRole("textbox", { name: "Message" });
  const state = page.locator('[data-part="state"]');
  await startServer(port);
  await page.goto(`${base}/v/map/what`);
  await composer.waitFor();

  if (scenario === "25.1") {
    check((await page.locator('[data-pane="right"] [data-island="chat"]').count()) === 1, "chat pane at the right");
    await send(page, "Summarise the open cards");
    const msg = page.locator('[data-part="message"]');
    check((await msg.count()) === 1 && (await msg.innerText()) === "Summarise the open cards", "message in the log at once");
    check((await composer.inputValue()) === "", "composer is empty");
    const box = page.locator('[data-part="reply"] .code-box');
    await box.waitFor({ timeout: T });
    check((await box.innerText()).includes("const answer = 42;"), "code fence in a box");
    const turn = page.locator("[data-turn]").first();
    const kids = await turn.locator("> *").evaluateAll((els) => els.map((e) => e.getAttribute("data-part")));
    check(kids[0] === "message" && kids.includes("reply"), `reply under its message: ${kids}`);
    await page.waitForFunction(() => /writing/.test(document.querySelector('[data-part="state"]')?.textContent ?? ""), null, { timeout: T });
    const st = await state.innerText();
    check(/writing/.test(st) && /\d+s/.test(st) && /\d+ tokens/.test(st), `state row: ${st}`);
    const [h, c] = await Promise.all([page.locator('[data-row="chat-header"]').boundingBox(), composer.boundingBox()]);
    check(h && c && Math.abs(h.y + h.height - c.y) < 2, "row directly above the composer");
    check((await page.locator('[data-part="turn-end"]').count()) === 0, "no end line while streaming");
    open("end1");
    const end = page.locator('[data-part="turn-end"]');
    await end.waitFor({ timeout: T });
    const t = await end.innerText();
    check(/\d+s/.test(t) && t.includes("$0.04"), `end line has duration and cost: ${t}`);
  } else if (scenario === "25.2") {
    await send(page, "Summarise the open cards");
    await page.getByText("First part.").waitFor({ timeout: T });
    await send(page, "Also list the ghosts");
    const second = page.locator('[data-part="message"]', { hasText: "Also list the ghosts" });
    await second.waitFor({ timeout: T });
    const reply1 = page.locator('[data-part="reply"]').first();
    const [rb, sb] = [await reply1.boundingBox(), await second.boundingBox()];
    check(rb && sb && sb.y >= rb.y + rb.height - 1, `second message below the first reply: ${JSON.stringify([rb, sb])}`);
    const waits = page.locator('[data-turn]').nth(1).locator('[data-part="waits"]');
    await waits.waitFor({ timeout: T });
    check((await waits.innerText()).includes("waits for the reply above"), "waits mark text");
    open("more1");
    await page.getByText("Second part.").waitFor({ timeout: T });
    const [rb2, sb2] = [await page.locator('[data-part="reply"]').first().boundingBox(), await second.boundingBox()];
    check(rb2 && sb2 && sb2.y >= rb2.y + rb2.height - 1, "further part of the first reply is above the second message");
    check((await page.locator('[data-turn]').first().innerText()).includes("Second part."), "further part is in the first turn");
    await page.locator('[data-turn]').nth(1).locator('[data-part="waits"]').waitFor({ state: "detached", timeout: T });
    await page.getByText("Reply two.").waitFor({ timeout: T });
  } else if (scenario === "25.3") {
    await send(page, "Keep working");
    await page.waitForFunction(() => /writing/.test(document.querySelector('[data-part="state"]')?.textContent ?? ""), null, { timeout: T });
    const st = await state.innerText();
    check(/\d+s/.test(st) && /\d+ tokens/.test(st), `state row: ${st}`);
    await page.getByRole("button", { name: "Interrupt" }).click();
    await page.waitForFunction(() => document.querySelector('[data-part="turn-end"]') !== null, null, { timeout: T });
    await page.waitForFunction(() => !/writing/.test(document.querySelector('[data-part="state"]')?.textContent ?? ""), null, { timeout: T });
    check((await state.innerText()) === "idle", `row is idle: ${await state.innerText()}`);
  } else if (scenario === "25.4") {
    for (let i = 1; i <= 8; i++) {
      await send(page, `Question ${i}`);
      await page.getByText(`Reply ${i} line 8`).waitFor({ timeout: T });
      await page.locator('[data-part="turn-end"]').nth(i - 1).waitFor({ timeout: T });
    }
    await page.goto(`${base}/v/map/what`);
    await page.getByText("Reply 8 line 8").waitFor({ timeout: T });
    const dims = await page.locator('[data-part="chat-log"]').evaluate((e) => [e.scrollHeight, e.clientHeight]);
    check(dims[0]! > dims[1]! * 2, `long log: ${dims}`);
    check(await atBottom(page), "page opens at the newest message");
    const last = await page.getByText("Reply 8 line 8").boundingBox();
    const log = await page.locator('[data-part="chat-log"]').boundingBox();
    check(last && log && last.y + last.height <= log.y + log.height + 1, "newest message in view");
    await page.mouse.move(log!.x + 50, log!.y + 50);
    await page.mouse.wheel(0, -100000);
    await page.waitForFunction(() => document.querySelector('[data-part="chat-log"]')!.scrollTop === 0, null, { timeout: T });
    check(!(await atBottom(page)), "scrolled up");
    await send(page, "Question 9");
    await page.getByText("Reply 9 line 8").waitFor({ timeout: T });
    check((await top(page)) === 0, `log stays where it is: ${await top(page)}`);
    await page.mouse.move(log!.x + 50, log!.y + 50);
    await page.mouse.wheel(0, 100000);
    await page.waitForFunction(() => { const e = document.querySelector('[data-part="chat-log"]')!; return e.scrollHeight - e.scrollTop - e.clientHeight <= 4; }, null, { timeout: T });
    await send(page, "Question 10");
    await page.getByText("Reply 10 line 8").waitFor({ timeout: T });
    check(await atBottom(page), "log scrolls to the new message at the bottom");
  } else if (scenario === "25.5") {
    const long = "x".repeat(200001);
    await send(page, long);
    const alert = page.locator('[data-part="error"]');
    await alert.waitFor({ timeout: T });
    check((await alert.innerText()).trim().length > 0, "error is shown");
    check((await page.locator('[data-part="message"]').count()) === 0, "the message left the thread");
    check((await composer.inputValue()) === long, "the words returned to the composer");
    await composer.fill("Make it three tries");
    await page.evaluate(() => {
      (window as unknown as { __marker: number }).__marker = 1;
    });
    appendFileSync(`${process.cwd()}/client/main.tsx`, "\n// a client edit\n");
    await page.waitForFunction(() => !(window as unknown as { __marker?: number }).__marker, null, { timeout: 20000 });
    await composer.waitFor({ timeout: T });
    check((await composer.inputValue()) === "Make it three tries", `draft kept: '${await composer.inputValue()}'`);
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
