// v0/49 steps: the buttons of a "Next:" line, in a real browser on a copy of the base project, with a scripted agent.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Page } from "@playwright/test";
import { check, fakeEnv, root, run, scratch, startServer, until, werkRun, work, writeScript, type Server } from "./h_common";

const scenario = process.argv[2] as string;
const ok = (...args: string[]): string => {
  const r = werkRun(undefined, work, ...args);
  if (r.code !== 0) throw new Error(`FAIL: werk ${args.join(" ")} exit ${r.code}: ${r.out}${r.err}`);
  return r.out;
};
ok("add", "checkout", "--title", "Checkout retries", "--why", "Why of checkout.", "--parent", "what");
ok("accept", "checkout", "--actor", "you");

const dir = scratch("werk-h49-");
const script = join(dir, "script.json");
let server: Server | undefined;
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
const sid = "s49";
let n = 0;
/** One agent message, then the end of the turn. */
const reply = (text: string) => {
  n += 1;
  return [
    { event: { type: "assistant", session_id: sid, message: { id: `m${n}`, content: [{ type: "text", text }] } } },
    { event: { type: "result", session_id: sid, is_error: false, duration_ms: 1000, total_cost_usd: 0.01 } },
  ];
};

async function start(texts: string[]): Promise<Page> {
  writeScript(script, { chat: { replies: texts.map(reply) } });
  server = await startServer(fakeEnv(script));
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  await page.goto(`${server.base}/map/checkout`);
  await page.getByRole("textbox", { name: "Message" }).waitFor({ timeout: 15000 });
  return page;
}
const composer = (page: Page) => page.getByRole("textbox", { name: "Message" });
async function say(page: Page, text: string) {
  const box = composer(page);
  await box.fill(text);
  await box.press("Enter");
}
/** Waits for the agent's message number `k` (1-based) to show. */
const agentMessages = (page: Page) => page.locator('[data-part="reply"]');
async function waitReply(page: Page, k: number) {
  await until(async () => (await agentMessages(page).count()) >= k && (await page.locator('[data-part="turn-end"]').count()) >= k, `agent message ${k}`);
}
const buttons = async (page: Page) =>
  (await page.locator('[data-part="next-button"]').allInnerTexts()).map((t) => t.trim());
/** The lines of the chat log of the project. */
function chatLines(): Record<string, any>[] {
  const folder = join(work, ".werk", "chat");
  return readdirSync(folder)
    .filter((f) => f.endsWith(".jsonl"))
    .flatMap((f) => readFileSync(join(folder, f), "utf8").split("\n").filter((l) => l.trim() !== ""))
    .map((l) => JSON.parse(l));
}

await run(
  async () => {
    if (scenario === "49.1") {
      const page = await start([`Pick one.\n\nNext: reply "go, 1" or "go, 2".`]);
      await say(page, "Which way?");
      await waitReply(page, 1);
      const got = await buttons(page);
      check(JSON.stringify(got) === JSON.stringify(["go, 1", "go, 2"]), `buttons: ${JSON.stringify(got)}`);
      const reply0 = page.locator('[data-part="reply"]').first();
      const group = reply0.locator("xpath=..");
      check((await group.locator("button").count()) === 2, `other buttons under the message: ${await group.locator("button").allInnerTexts()}`);
      check((await page.locator('[data-part="chat-log"] button').count()) === 2, "other buttons in the chat log");
    } else if (scenario === "49.2") {
      const page = await start([`Pick one.\n\nNext: reply "go, 1" or "go, 2".`, "Going with two.", "You are welcome."]);
      await say(page, "Which way?");
      await waitReply(page, 1);
      const box = composer(page);
      await box.fill("half-written note");
      await page.locator('[data-part="next-button"]', { hasText: "go, 2" }).click();
      await page.locator('[data-part="message"]', { hasText: /^go, 2$/ }).waitFor({ timeout: 15000 });
      check((await box.inputValue()) === "half-written note", `composer: ${await box.inputValue()}`);
      await until(() => chatLines().some((l) => l.kind === "spoken" && l.text === "go, 2"), "the log line of go, 2");
      const goLine = chatLines().find((l) => l.kind === "spoken" && l.text === "go, 2") as Record<string, any>;
      check(goLine.button === true, `the log line of go, 2: ${JSON.stringify(goLine)}`);
      await waitReply(page, 2);
      await say(page, "thanks");
      await page.locator('[data-part="message"]', { hasText: /^thanks$/ }).waitFor({ timeout: 15000 });
      check((await page.locator('[data-part="next-button"]').count()) === 0, `buttons remain: ${await buttons(page)}`);
      await until(() => chatLines().some((l) => l.kind === "spoken" && l.text === "thanks"), "the log line of thanks");
      const thanks = chatLines().find((l) => l.kind === "spoken" && l.text === "thanks") as Record<string, any>;
      check(thanks.button !== true, `the log line of thanks: ${JSON.stringify(thanks)}`);
      check(thanks.button === false, `thanks records no button as false: ${JSON.stringify(thanks)}`);
    } else if (scenario === "49.3") {
      const page = await start([
        `Done.\n\nNext: click ✓ on the card, or say "next".`,
        "Done.\n\nNext: pick 1, 2 or 3.",
        "Done.\n\nNext: pick option A.",
      ]);
      await say(page, "one");
      await waitReply(page, 1);
      let got = await buttons(page);
      check(JSON.stringify(got) === JSON.stringify(["next"]), `first buttons: ${JSON.stringify(got)}`);
      await say(page, "two");
      await waitReply(page, 2);
      got = await buttons(page);
      check(JSON.stringify(got) === JSON.stringify(["1", "2", "3"]), `second buttons: ${JSON.stringify(got)}`);
      await say(page, "three");
      await waitReply(page, 3);
      got = await buttons(page);
      check(got.length === 0, `third buttons: ${JSON.stringify(got)}`);
    } else if (scenario === "49.4") {
      const page = await start([`So the title should say "paused".\n\nNext: merge it`]);
      await say(page, "Which title?");
      await waitReply(page, 1);
      const got = await buttons(page);
      check(got.length === 0, `buttons: ${JSON.stringify(got)}`);
      check((await page.locator('[data-part="chat-log"] button').count()) === 0, "a button in the chat log");
      const box = composer(page);
      check(await box.isEnabled(), "composer disabled");
      await box.fill("merge it please");
      check((await box.inputValue()) === "merge it please", "composer did not take the typed reply");
    } else throw new Error(`unknown scenario ${scenario}`);
  },
  async () => {
    await browser?.close();
    await server?.stop();
  },
);
void root;
