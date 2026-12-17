// v0/33 steps: the Next line of an agent message as buttons, in a browser on a copy of the base project, with the checkout's fake agent.
import { readFileSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { chromium, type Page } from "@playwright/test";

const root = process.env.WERK_ROOT as string;
const work = process.env.WERK_WORK as string;
const dist = process.env.WERK_DIST as string;
const scratch = process.env.WERK_SCRATCH as string;
const scenario = process.argv[2] as string;
const cli = `${root}/core/program/src/cli.ts`;
const T = 10000;
const failures: string[] = [];
const check = (cond: unknown, msg: string): void => {
  if (!cond) throw new Error(`FAIL: ${msg}`);
};
/** A check that does not stop the scenario: the later checks still run. */
const soft = (cond: unknown, msg: string): void => {
  if (!cond) failures.push(msg);
};
const ok = (...args: string[]): void => {
  const r = Bun.spawnSync([process.execPath, cli, ...args], { cwd: work, env: process.env });
  if (r.exitCode !== 0) throw new Error(`FAIL: werk ${args.join(" ")} exit ${r.exitCode}: ${r.stdout}${r.stderr}`);
};

// The output lines of Claude Code, as the checkout's own browser tests write them.
const line = (event: Record<string, unknown>) => ({ event });
const init = line({ type: "system", subtype: "init", session_id: "n33-session" });
const result = line({ type: "result", subtype: "success", is_error: false, total_cost_usd: 0.1, duration_ms: 1000 });
const text = (id: string, words: string) => {
  const half = Math.ceil(words.length / 2);
  const stream = (event: Record<string, unknown>) => line({ type: "stream_event", event });
  return [
    stream({ type: "message_start", message: { id } }),
    stream({ type: "content_block_start", index: 0, content_block: { type: "text" } }),
    stream({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: words.slice(0, half) } }),
    stream({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: words.slice(half) } }),
    line({ type: "assistant", message: { id, content: [{ type: "text", text: words }] } }),
  ];
};
const reply = (id: string, words: string, first = false) => [...(first ? [init] : []), ...text(id, words), result];
const script = join(scratch, "script.json");
const play = (...replies: unknown[][]) => writeFileSync(script, JSON.stringify({ roles: { chat: { replies } } }));

const composer = (page: Page) => page.getByRole("textbox", { name: "Message" });
const send = async (page: Page, message: string) => {
  await composer(page).fill(message);
  await composer(page).press("Enter");
};
const turn = (page: Page, n: number) => page.locator("[data-turn]").nth(n);
const buttonNames = (page: Page, n: number) => turn(page, n).getByRole("button").evaluateAll((els) => els.map((e) => (e.textContent ?? "").trim()));
const chatLog = () =>
  readFileSync(join(work, ".werk", "chat", "chat.jsonl"), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { speaker: string; kind: string; text: string; turn: string });

let server: ReturnType<typeof Bun.spawn> | undefined;
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
let failure: unknown;
try {
  ok("add", "checkout-retry", "--title", "Checkout retries a failed payment", "--why", "A payment that fails is tried again.", "--parent", "what");
  ok("accept", "checkout-retry", "--actor", "you");
  // The command line starts a core of its own for the folder. It stops, so the core with the built client can take the map.
  const info = join(work, ".werk", "core.json");
  if (await Bun.file(info).exists()) {
    const pid = Number(/"pid":(\d+)/.exec(await Bun.file(info).text())?.[1]);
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

  if (scenario === "33.1") play(reply("m1", 'All set.\nNext: reply "go, 1" or "go, 2".', true));
  else if (scenario === "33.2")
    play(reply("m1", "Which one?\nNext: pick 1, 2 or 3.", true), reply("m2", "Noted."), reply("m3", "Welcome."));
  else if (scenario === "33.3")
    play(reply("m1", 'Look at it.\nNext: click ✓ on the card, or say "next".', true), reply("m2", 'Checked.\nNext: the title should say "paused".'));
  else if (scenario === "33.4") play(reply("m1", 'Ready.\nNext: say "merge it", or say "merge it" and then "later".', true), reply("m2", "Merged."));
  else throw new Error(`unknown scenario ${scenario}`);

  const env = {
    ...process.env,
    PATH: [`${root}/testing/fake-agent/bin`, ...(process.env.PATH ?? "").split(delimiter)].join(delimiter),
    WERK_FAKE_SCRIPT: script,
  };
  server = Bun.spawn([process.execPath, `${process.env.WERK_HERE}/n33_core.ts`, work, dist], { cwd: work, stdout: "pipe", stderr: "pipe", env });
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
    void pump(server?.stdout as ReadableStream<Uint8Array>);
    void pump(server?.stderr as ReadableStream<Uint8Array>);
  });

  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto(`${url}/map/checkout-retry`);
  await composer(page).waitFor({ timeout: T });
  const ended = (n: number) => page.locator("[data-turn-end]").nth(n - 1).waitFor({ timeout: T });

  if (scenario === "33.1") {
    await send(page, "start");
    await ended(1);
    check((await turn(page, 0).innerText()).includes("All set."), "the agent message shows");
    const names = await buttonNames(page, 0);
    check(names.length === 2, `two buttons under the message, saw ${JSON.stringify(names)}`);
    check(names[0] === "go, 1" && names[1] === "go, 2", `labels in order and whole: ${JSON.stringify(names)}`);
  } else if (scenario === "33.2") {
    await send(page, "start");
    await ended(1);
    check(JSON.stringify(await buttonNames(page, 0)) === JSON.stringify(["1", "2", "3"]), `three buttons: ${JSON.stringify(await buttonNames(page, 0))}`);
    await composer(page).fill("check the title");
    await turn(page, 0).getByRole("button", { name: "2", exact: true }).click();
    await turn(page, 1).locator('[data-role="message"]').waitFor({ timeout: T });
    check((await turn(page, 1).locator('[data-role="message"]').innerText()).trim() === "2", "the log shows the message 2 from the person");
    check((await composer(page).inputValue()) === "check the title", `the draft stays: ${await composer(page).inputValue()}`);
    await ended(2);
    const lines = chatLog();
    const spoken = lines.find((l) => l.speaker === "person" && l.kind === "spoken" && l.text === "2");
    check(spoken, `the person's message 2 is in the log: ${JSON.stringify(lines)}`);
    const same = lines.filter((l) => l.speaker === "person" && l.kind === "tooling" && l.turn === spoken?.turn);
    check(same.some((l) => /next button/i.test(l.text)), `the message is marked as sent by a button: ${JSON.stringify(same)}`);
    check(same.some((l) => l.text.includes("#checkout-retry")), `the open card is attached: ${JSON.stringify(same)}`);
    await send(page, "thanks");
    await turn(page, 2).waitFor({ timeout: T });
    await ended(3);
    check((await page.getByRole("button", { name: "1", exact: true }).count()) === 0, "button 1 is gone");
    check((await page.getByRole("button", { name: "2", exact: true }).count()) === 0, "button 2 is gone");
    check((await page.getByRole("button", { name: "3", exact: true }).count()) === 0, "button 3 is gone");
    check((await buttonNames(page, 0)).length === 0, "no button under the first agent message");
  } else if (scenario === "33.3") {
    await send(page, "one");
    await ended(1);
    const first = await buttonNames(page, 0);
    check(JSON.stringify(first) === JSON.stringify(["next"]), `the first message shows exactly one button, next: ${JSON.stringify(first)}`);
    check((await page.getByRole("button", { name: "✓" }).count()) === 0, "no button for ✓");
    await send(page, "two");
    await ended(2);
    const second = await buttonNames(page, 1);
    check(second.length === 0, `the second message shows no button: ${JSON.stringify(second)}`);
  } else if (scenario === "33.4") {
    await send(page, "start");
    await ended(1);
    const names = await buttonNames(page, 0);
    check(JSON.stringify(names) === JSON.stringify(["merge it", "later"]), `two buttons, in order: ${JSON.stringify(names)}`);
    // The mark for a conversation that waits for the person: any state of the pane that says so.
    const state = await page.locator("[data-turn-state]").first().getAttribute("data-turn-state");
    const head = await page.locator("[data-turn-text]").first().innerText();
    soft(state === "waiting" || /waiting for (you|the person)|waits for (you|the person)/i.test(head), `no mark that the conversation waits for the person: state=${state} header=${JSON.stringify(head)}`);
    await turn(page, 0).getByRole("button", { name: "later", exact: true }).click();
    await turn(page, 1).locator('[data-role="message"]').waitFor({ timeout: T });
    check((await turn(page, 1).locator('[data-role="message"]').innerText()).trim() === "later", "the log shows the message later");
    await ended(2);
    const lines = chatLog();
    const spoken = lines.find((l) => l.speaker === "person" && l.kind === "spoken" && l.text === "later");
    check(spoken, `the message later is in the log: ${JSON.stringify(lines)}`);
    check(
      lines.some((l) => l.turn === spoken?.turn && l.kind === "tooling" && /next button/i.test(l.text)),
      "the message is marked as sent by a button",
    );
  }
  if (failures.length) throw new Error(`FAIL: ${failures.join("; ")}`);
  console.log(`ok ${scenario}`);
} catch (e) {
  failure = e;
}
await browser?.close();
server?.kill();
if (failure) {
  console.log(String((failure as Error).stack ?? failure));
  process.exit(1);
}
process.exit(0);
