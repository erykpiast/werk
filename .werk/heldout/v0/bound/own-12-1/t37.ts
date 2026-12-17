// v0/37 browser steps: a real server on a copy of the base project, a held-out chat agent, Playwright.
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { chromium, type Page } from "@playwright/test";

const root = process.env.WERK_ROOT as string;
const work = process.env.WERK_WORK as string;
const scenario = process.argv[2] as string;
const here = `${root}/.werk-heldout`;
const main = `${root}/server/cli/main.ts`;
const dir = mkdtempSync(join(tmpdir(), "t37-"));
const env = {
  ...process.env,
  PATH: [`${here}/t37-bin`, ...(process.env.PATH ?? "").split(delimiter)].join(delimiter),
  WERK_T37_DIR: dir,
};
const T = 10000;
function check(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`FAIL: ${msg}`);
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
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/api/status`)).ok) return;
    } catch {}
    await Bun.sleep(100);
  }
  throw new Error("the server did not start");
}

const sid = { session_id: "t37-session" };
let pushes = 0;
let msgs = 0;
/** The agent prints these event lines on its own. */
function push(...events: unknown[]): void {
  pushes += 1;
  writeFileSync(
    `${dir}/push/${String(pushes).padStart(4, "0")}.jsonl`,
    `${events.map((e) => JSON.stringify(e)).join("\n")}\n`,
  );
}
/** The agent finishes one text message. */
function say(text: string): void {
  msgs += 1;
  push(
    { type: "assistant", ...sid, message: { id: `p${msgs}`, content: [{ type: "text", text }] } },
    { type: "result", ...sid, is_error: false, duration_ms: 1000, total_cost_usd: 0.01 },
  );
}
const inbox = (): string[] => {
  try {
    return readFileSync(`${dir}/inbox.jsonl`, "utf8").split("\n").filter(Boolean);
  } catch {
    return [];
  }
};

const PNG = [
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1,
  0, 0, 0, 1, 8, 6, 0, 0, 0, 0x1f, 0x15, 0xc4, 0x89, 0, 0, 0, 0x0d, 0x49, 0x44, 0x41, 0x54, 0x78,
  0x9c, 0x63, 0xf8, 0xff, 0xff, 0x3f, 0, 5, 0xfe, 2, 0xfe, 0xa7, 0x35, 0x81, 0x84, 0, 0, 0, 0, 0x49,
  0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
];
async function paste(page: Page): Promise<void> {
  await page.getByRole("textbox", { name: "Message" }).focus();
  await page.evaluate((bytes) => {
    const data = new DataTransfer();
    data.items.add(new File([new Uint8Array(bytes)], "shot.png", { type: "image/png" }));
    const box = document.querySelector('[data-part="composer"]') as HTMLElement;
    box.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
    );
  }, PNG);
}

const port = await freePort();
const base = `http://127.0.0.1:${port}`;
const browser = await chromium.launch();
let failure: unknown;
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  const composer = page.getByRole("textbox", { name: "Message" });
  const buttons = page.locator('[data-part="next-button"]');
  await startServer(port);
  // The conversation is open when the agent has answered one message.
  await page.goto(`${base}/v/map/how`);
  await composer.waitFor();
  await composer.pressSequentially("hello");
  await composer.press("Enter");
  await page.getByText("Hi back").first().waitFor({ timeout: T });
  await composer.fill("");

  if (scenario === "37.1") {
    await composer.pressSequentially("also check the logs");
    await paste(page);
    await page.locator('[data-part="chip"][data-status="done"]').waitFor({ timeout: T });
    const before = await composer.inputValue();
    check(before.includes("also check the logs"), `draft: ${before}`);
    say('Done with the change.\n\n**Next: say "merge it"**');
    await buttons.first().waitFor({ timeout: T });
    check((await buttons.count()) === 1, `buttons: ${await buttons.count()}`);
    check(
      ((await buttons.first().textContent()) ?? "").trim() === "merge it",
      `label: ${await buttons.first().textContent()}`,
    );
    const sent = inbox().length;
    await buttons.first().click();
    await page
      .locator('[data-part="message"]', { hasText: "merge it" })
      .first()
      .waitFor({ timeout: T });
    for (let i = 0; i < 100 && inbox().length === sent; i++) await Bun.sleep(100);
    const last = inbox().at(-1) ?? "";
    check(inbox().length > sent, "the agent got no message");
    check(last.includes("merge it") && last.includes("how"), `agent got: ${last}`);
    check(
      (await composer.inputValue()) === before,
      `composer: ${JSON.stringify(await composer.inputValue())} was ${JSON.stringify(before)}`,
    );
    check((await composer.inputValue()).includes("also check the logs"), "draft lost");
    check((await page.locator('[data-part="chip"]').count()) === 1, "chip count");
    check(
      (await page.locator('[data-part="chip"]').first().getAttribute("data-status")) === "done",
      "chip status",
    );
  } else if (scenario === "37.2") {
    say("All set.\n\nNext: reply “ship it” when ready");
    const ship = page.locator('[data-part="next-button"]', { hasText: "ship it" });
    await ship.waitFor({ timeout: T });
    check(
      ((await ship.textContent()) ?? "").trim() === "ship it",
      `label: ${await ship.textContent()}`,
    );
    await composer.pressSequentially("a message of my own");
    await composer.press("Enter");
    await page.getByText("a message of my own").first().waitFor({ timeout: T });
    await ship.waitFor({ state: "detached", timeout: T });
    check((await buttons.count()) === 0, "buttons after my message");
    await page.getByText("Hi back").nth(1).waitFor({ timeout: T });
    say('Tests are ready.\n\nNext: say "run the tests"');
    await buttons.first().waitFor({ timeout: T });
    await Bun.sleep(500);
    check((await buttons.count()) === 1, `buttons: ${await buttons.count()}`);
    check(
      ((await buttons.first().textContent()) ?? "").trim() === "run the tests",
      `label: ${await buttons.first().textContent()}`,
    );
  } else if (scenario === "37.3") {
    say("Almost done.\n\nNext: merge it");
    await page.getByText("Almost done.").first().waitFor({ timeout: T });
    await Bun.sleep(500);
    check((await buttons.count()) === 0, `buttons: ${await buttons.count()}`);
    check(await page.getByText("Next: merge it").first().isVisible(), "message text hidden");
    check(
      (await page.locator("button", { hasText: "merge it" }).count()) === 0,
      "a merge it button exists",
    );
  } else if (scenario === "37.4") {
    const call = (id: string, extra: object) => ({
      type: "assistant",
      ...sid,
      message: {
        id: `a-${id}`,
        content: [
          { type: "tool_use", id, name: "Bash", input: { command: "werk show retry", ...extra } },
        ],
      },
    });
    const result = (id: string, text: string) => ({
      type: "user",
      ...sid,
      message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: text }] },
    });
    push(
      call("tu1", {}),
      result("tu1", "OUTPUT-ONE"),
      call("tu2", { description: "second" }),
      result("tu2", "OUTPUT-TWO"),
      { type: "result", ...sid, is_error: false, duration_ms: 1000, total_cost_usd: 0.01 },
    );
    const line = page.locator('[data-part="tools-line"]');
    await line.first().waitFor({ timeout: T });
    check(
      (await page.locator('[data-part="tools-line"]').count()) === 1,
      "more than one tools line",
    );
    const text = ((await line.first().textContent()) ?? "").trim();
    check(text === "Bash werk show retry · 2 calls", `line: ${JSON.stringify(text)}`);
    check(
      (await page
        .locator('[data-part="tools"]')
        .first()
        .evaluate((d) => (d as HTMLDetailsElement).open)) === false,
      "run is open",
    );
    check(
      !(await page
        .getByText("OUTPUT-ONE")
        .first()
        .isVisible()
        .catch(() => false)),
      "output visible while closed",
    );
    check(
      !(await page
        .getByText("OUTPUT-TWO")
        .first()
        .isVisible()
        .catch(() => false)),
      "output two visible while closed",
    );
    await line.first().click();
    await page.getByText("OUTPUT-TWO").first().waitFor({ state: "visible", timeout: T });
    check(await page.getByText("OUTPUT-ONE").first().isVisible(), "output one hidden");
    check((await page.locator('[data-part="tool-call"]').count()) === 2, "call count");
    check((await page.locator('[data-part="tool-result"]').count()) === 2, "result count");
    const calls = await page.locator('[data-part="tool-call"]').allTextContents();
    check(
      calls.every((c) => c.includes("werk show retry")),
      `calls: ${JSON.stringify(calls)}`,
    );
    check(calls[1]?.includes("second"), `second call input: ${JSON.stringify(calls)}`);
  } else if (scenario === "37.5") {
    const bg = page.locator('[data-part="background"]');
    check((await bg.count()) === 0, "background line before the report");
    say(Array.from({ length: 80 }, (_, i) => `line ${i}`).join("\n\n"));
    await page.getByText("line 79").first().waitFor({ timeout: T });
    push({
      type: "system",
      subtype: "background_tasks_changed",
      ...sid,
      tasks: [{ id: "a" }, { id: "b" }],
    });
    await bg.waitFor({ timeout: T });
    const t = ((await bg.textContent()) ?? "").trim();
    check(/2 background tasks run/.test(t), `line: ${t}`);
    const inLog = await bg.evaluate((el) => el.closest('[data-part="chat-log"]') !== null);
    check(!inLog, "the line is inside the scrolling log");
    const log = page.locator('[data-part="chat-log"]');
    const scrollable = await log.evaluate((el) => el.scrollHeight > el.clientHeight);
    check(scrollable, "the log does not scroll");
    await log.evaluate((el) => {
      el.scrollTop = 0;
    });
    check(await bg.isVisible(), "line hidden after scroll");
    const b = await bg.boundingBox();
    check(b && b.y >= 0 && b.y + b.height <= 800, `line out of view: ${JSON.stringify(b)}`);
    push({ type: "system", subtype: "background_tasks_changed", ...sid, tasks: [] });
    await bg.waitFor({ state: "detached", timeout: T });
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
