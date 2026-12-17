// v0/23 chat steps: a real server on a copy of the base project, a scripted chat agent, Playwright.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { chromium, type Page } from "@playwright/test";

const root = process.env.WERK_ROOT as string;
const here = process.env.WERK_HERE as string;
const work = process.env.WERK_WORK as string;
const scenario = process.argv[2] as string;
const T = 15000;
const check = (cond: unknown, msg: string): void => {
  if (!cond) throw new Error(`FAIL: ${msg}`);
};

// Steps of the checkout's fake agent: lines of Claude Code's output.
type Step = Record<string, unknown>;
const line = (event: Record<string, unknown>): Step => ({ event });
const stream = (event: Record<string, unknown>): Step => line({ type: "stream_event", event });
const init = line({ type: "system", subtype: "init", session_id: "c23-session" });
const wait = (ms: number): Step => ({ wait: ms });
const result = (cost = 0.25, ms = 2000): Step =>
  line({ type: "result", subtype: "success", is_error: false, total_cost_usd: cost, duration_ms: ms });
function text(id: string, first: string, second: string, pause = 0): Step[] {
  return [
    stream({ type: "message_start", message: { id } }),
    stream({ type: "content_block_start", index: 0, content_block: { type: "text" } }),
    stream({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: first } }),
    stream({ type: "message_delta", usage: { output_tokens: 7 } }),
    ...(pause > 0 ? [wait(pause)] : []),
    stream({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: second } }),
    line({ type: "assistant", message: { id, content: [{ type: "text", text: first + second }] } }),
  ];
}
function tool(id: string, name: string, input: Record<string, unknown>, output?: string): Step[] {
  return [
    line({ type: "assistant", message: { id: `m-${id}`, content: [{ type: "tool_use", id, name, input }] } }),
    ...(output === undefined
      ? []
      : [line({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content: output }] } })]),
  ];
}

// The project: the base project plus the card "Checkout retries".
const scratch = mkdtempSync(join(tmpdir(), "werk-c23-"));
const home = join(scratch, "home");
mkdirSync(home);
const cli = (...args: string[]) => {
  const r = Bun.spawnSync([process.execPath, join(root, "core/program/src/cli.ts"), ...args], { cwd: work, env: process.env });
  check(r.exitCode === 0, `werk ${args.join(" ")}: ${r.stdout}${r.stderr}`);
};
cli("add", "checkout-retry", "--title", "Checkout retries", "--why", "A failed payment is tried again.", "--parent", "what");
cli("accept", "checkout-retry", "--actor", "you");
// The commands started a background server for the map: stop it, so that the test server holds the map alone.
{
  const info = join(work, ".werk", "core.json");
  const pid = existsSync(info) ? Number(/"pid":(\d+)/.exec(readFileSync(info, "utf8"))?.[1]) : 0;
  if (pid) {
    try {
      process.kill(pid, "SIGTERM");
    } catch {}
    for (let i = 0; i < 100; i++) {
      try {
        process.kill(pid, 0);
      } catch {
        break;
      }
      await Bun.sleep(100);
    }
  }
}

const scriptPath = join(scratch, "script.json");
const play = (...replies: Step[][]) => writeFileSync(scriptPath, JSON.stringify({ roles: { chat: { replies } } }));

const FIRST = "**Three** tries, ";
const SECOND = "as asked.\n\n- no more";
if (scenario === "23.1") play([init, ...text("m1", FIRST, SECOND, 2500), result(0.25, 2000)]);
else if (scenario === "23.2")
  play(
    [init, ...text("a1", "part one", ""), wait(2500), ...text("a2", "part two", ""), result()],
    [...text("b1", "for the second", ""), result()],
  );
else if (scenario === "23.3")
  play([
    init,
    ...tool("t1", "Read", { file_path: "src/a.ts" }, "file text"),
    ...tool("t2", "Glob", { pattern: "*.ts" }, "a.ts"),
    ...tool("t3", "Bash", { command: "werk show retry\nsleep 30" }),
    wait(30000),
    ...text("m9", "never", ""),
    result(),
  ]);
else play([init, ...text("m1", "unused", ""), result()]);

// The server: a built client from a scratch folder, the checkout's own core, the fake agent first on the search list.
const dist = join(scratch, "dist");
const b = Bun.spawnSync([join(root, "node_modules/.bin/vite"), "build", "--config", join(here, "u16_vite.config.ts")], {
  cwd: here,
  env: { ...process.env, WERK_HELDOUT_DIST: dist },
  stdout: "pipe",
  stderr: "pipe",
});
check(b.exitCode === 0, `client build failed: ${b.stdout}${b.stderr}`);
const env: Record<string, string> = {};
for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^(WERK_(?!PORT_)|CLAUDE|ANTHROPIC_|GIT_)/.test(k)) env[k] = v;
env.HOME = home;
env.PATH = [join(root, "testing/fake-agent/bin"), ...(process.env.PATH ?? "").split(delimiter)].join(delimiter);
env.WERK_FAKE_SCRIPT = scriptPath;
const server = Bun.spawn([process.execPath, join(here, "u16_core.ts"), work, dist], { cwd: work, stdout: "pipe", stderr: "pipe", env });
let seen = "";
const url = await new Promise<string>((resolve, reject) => {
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
  void pump(server.stdout);
  void pump(server.stderr);
});

const composer = (page: Page) => page.getByRole("textbox", { name: "Message" });
const headerText = (page: Page) => page.locator("[data-turn-text]");
async function send(page: Page, message: string) {
  await composer(page).fill(message);
  await composer(page).press("Enter");
}
const opts = { timeout: T };
const text_ = async (loc: ReturnType<Page["locator"]>) => (await loc.innerText()).replace(/\s+/g, " ").trim();

const browser = await chromium.launch();
let failure: unknown;
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto(`${url}/map/checkout-retry`);
  await composer(page).waitFor(opts);

  if (scenario === "23.1") {
    check((await page.locator("[data-turn]").count()) === 0, "the chat has no messages");
    await send(page, "Make it three tries");
    const turn = page.locator("[data-turn]").first();
    await turn.locator('[data-role="message"]').waitFor(opts);
    check((await text_(turn.locator('[data-role="message"]'))) === "Make it three tries", "the message shows");
    check((await page.locator('[data-state="empty"]').count()) === 0, "the starter buttons are gone");
    // While the reply streams: the pulsing dot, a state, the seconds and the tokens.
    const dot = page.locator('[data-turn-state="running"] [data-pulse]');
    await dot.waitFor(opts);
    const anim = await dot.evaluate((e) => getComputedStyle(e).animationName);
    check(anim !== "none" && anim !== "", `the dot pulses: ${anim}`);
    await page.waitForFunction(
      () => /^(thinking|running a tool|writing) · \d+s · \d+(\.\d)?k? tokens$/.test(document.querySelector("[data-turn-text]")?.textContent ?? ""),
      undefined,
      opts,
    );
    const streaming = turn.locator('[data-part="streaming"]');
    await streaming.waitFor(opts);
    check((await text_(streaming)).includes("Three tries"), `the reply streams: ${await text_(streaming)}`);
    check((await streaming.locator("strong").innerText()) === "Three", "Markdown is rendered while it streams");
    check((await text_(headerText(page))).startsWith("writing"), `state is writing: ${await text_(headerText(page))}`);
    const done = turn.locator('[data-part="text"]');
    await done.waitFor(opts);
    check((await done.locator("strong").innerText()) === "Three", "Markdown is rendered when the block ends");
    check((await done.locator("li").count()) === 1, "a list item is rendered");
    const end = turn.locator("[data-turn-end]");
    await end.waitFor(opts);
    check(/2s/.test(await text_(end)) && /\$0\.25/.test(await text_(end)), `the turn end line: ${await text_(end)}`);
    check(/2s/.test(await text_(headerText(page))) && /\$0\.25/.test(await text_(headerText(page))), `the header row shows duration and cost: ${await text_(headerText(page))}`);
    check((await page.locator('[data-state="empty"]').count()) === 0, "the starter buttons stay gone");
  } else if (scenario === "23.2") {
    await send(page, "Summarise the open cards");
    const first = page.locator("[data-turn]").first();
    await first.locator('[data-part]').filter({ hasText: "part one" }).waitFor(opts);
    await send(page, "Also list the ghosts");
    const second = page.locator("[data-turn]").nth(1);
    const waiting = second.locator("[data-waiting]");
    await waiting.waitFor(opts);
    check((await text_(waiting)).includes("waits for the reply above"), `waits text: ${await text_(waiting)}`);
    // The second message shows below the first reply.
    const firstReplyBox = await first.locator('[data-part]').first().boundingBox();
    const secondMsgBox = await second.locator('[data-role="message"]').boundingBox();
    check(firstReplyBox && secondMsgBox && secondMsgBox.y > firstReplyBox.y, "the second message is below the first reply");
    // A later part of the first reply lands in the first turn, above the second message.
    await first.getByText("part two").waitFor(opts);
    check((await second.getByText("part two").count()) === 0, "part two is not under the second message");
    const partTwo = await first.getByText("part two").boundingBox();
    const secondMsg = await second.locator('[data-role="message"]').boundingBox();
    check(partTwo && secondMsg && partTwo.y < secondMsg.y, "part two is above the second message");
    await page.waitForFunction(() => document.querySelectorAll("[data-waiting]").length === 0, undefined, opts);
    await second.getByText("for the second").waitFor(opts);
    check((await second.getByText("waits for the reply above").count()) === 0, "the waiting text is gone");
    const reply2 = await second.getByText("for the second").boundingBox();
    const msg2 = await second.locator('[data-role="message"]').boundingBox();
    check(reply2 && msg2 && reply2.y > msg2.y, "the second reply is under the second message");
  } else if (scenario === "23.3") {
    await send(page, "Look around");
    const run = page.locator("[data-run]");
    await run.waitFor(opts);
    await page.waitForFunction(() => /3 calls/.test(document.querySelector("[data-run]")?.textContent ?? ""), undefined, opts);
    check((await run.count()) === 1, "one line for the calls");
    check((await run.getAttribute("open")) === null, "the line is closed");
    check((await text_(run.locator("[data-run-line]"))) === "Bash werk show retry", `the line: ${await text_(run.locator("[data-run-line]"))}`);
    check((await text_(run)).includes("3 calls"), "the count is 3");
    const timer = run.locator("[data-timer]");
    await timer.waitFor(opts);
    const t0 = Number(/(\d+)s/.exec(await text_(timer))?.[1]);
    await page.waitForFunction(
      (t) => Number(/(\d+)s/.exec(document.querySelector("[data-timer]")?.textContent ?? "")?.[1] ?? -1) > t,
      t0,
      opts,
    );
    await run.locator("summary").click();
    check((await run.locator("[data-call]").count()) === 3, "three calls show");
    const all = await text_(run);
    for (const s of ["src/a.ts", "file text", "*.ts", "a.ts", "werk show retry"]) check(all.includes(s), `the open line shows ${s}: ${all}`);
    const stop = page.getByRole("button", { name: "Stop the turn" });
    check((await stop.getAttribute("data-icon")) === "dot", "the dot shows");
    await stop.hover();
    await page.waitForFunction(() => document.querySelector('[aria-label="Stop the turn"]')?.getAttribute("data-icon") === "stop", undefined, opts);
    await stop.click();
    await page.locator("[data-turn-end]").waitFor(opts);
    await page.locator('[data-turn-state="idle"]').waitFor(opts);
    check((await page.getByRole("button", { name: "Stop the turn" }).count()) === 0, "no stop control while no turn runs");
    check(!(await text_(headerText(page))).match(/thinking|writing|running a tool/), `the header row shows no turn: ${await text_(headerText(page))}`);
    // The pointer over the still dot gives no stop icon.
    await page.locator('[data-pulse="still"]').hover();
    await Bun.sleep(300);
    check((await page.locator('[data-icon="stop"]').count()) === 0, "no stop icon over the still dot");
    check((await page.getByRole("button", { name: "Stop the turn" }).count()) === 0, "no stop button over the still dot");
  } else if (scenario === "23.4") {
    await page.locator('[data-state="empty"]').waitFor(opts);
    server.kill("SIGTERM");
    await Promise.race([server.exited, Bun.sleep(8000)]);
    await send(page, "Retry the build");
    const toast = page.locator("[data-toast]");
    await toast.waitFor(opts);
    const reason = await text_(toast);
    check(/not sent/i.test(reason) && reason.replace(/message not sent/i, "").replace(/[:\s]/g, "").length > 0, `the toast gives a reason: ${reason}`);
    check((await composer(page).inputValue()) === "Retry the build", "the composer holds the text again");
    check((await page.locator("[data-turn]").count()) === 0, "the message does not show in the chat log");
    check((await page.getByText("Retry the build", { exact: true }).count()) === 0 || (await page.locator('[data-role="message"]').count()) === 0, "no message in the log");
    await page.waitForFunction(() => document.querySelectorAll("[data-toast]").length === 0, undefined, { timeout: 9000 });
  } else if (scenario === "23.5") {
    const empty = page.locator('[data-state="empty"]');
    await empty.waitFor(opts);
    check((await empty.locator("p").first().innerText()).trim().length > 0, "a short heading shows");
    const starter = empty.getByRole("button", { name: "Explain this card" });
    check((await starter.count()) === 1, "the starter button shows");
    check((await empty.getByRole("button").count()) >= 2, "more starter buttons show");
    await starter.click();
    check((await composer(page).inputValue()) === "Explain this card", "the composer holds the starter");
    await Bun.sleep(500);
    check((await page.locator("[data-turn]").count()) === 0, "the chat log has no message");
    await composer(page).press("Enter");
    const msg = page.locator('[data-role="message"]');
    await msg.waitFor(opts);
    check((await text_(msg.first())) === "Explain this card", "the message shows");
    check((await page.locator('[data-state="empty"]').count()) === 0, "the starter buttons are gone");
  } else throw new Error(`no scenario ${scenario}`);
} catch (e) {
  failure = e;
}
await browser.close().catch(() => {});
server.kill("SIGTERM");
rmSync(scratch, { recursive: true, force: true });
if (failure) {
  console.log(String((failure as Error).stack ?? failure));
  process.exit(1);
}
console.log("ok");
process.exit(0);
