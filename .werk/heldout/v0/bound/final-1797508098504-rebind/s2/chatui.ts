// Held-out steps 14.1 14.3 14.4 15.1-15.5 31.1-31.4: the web chat pane of werk serve, driven in a real browser with the fake agent.
// Usage: bun chatui.ts <scenario>. Env from chatui_lib.sh: WERK_ROOT (checkout), WERK_DIST (client build), WERK_PROJ (project copy), WERK_SCRATCH.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { delimiter, join } from "node:path";
import { chromium, type BrowserContext, type Locator, type Page } from "@playwright/test";

const ROOT = process.env.WERK_ROOT as string;
const DIST = process.env.WERK_DIST as string;
const PROJ = process.env.WERK_PROJ as string;
const SCRATCH = process.env.WERK_SCRATCH as string;
const S2 = process.env.WERK_S2 as string;
const scenario = process.argv[2] as string;
const SCRIPT = join(SCRATCH, "script.json");
const RECORDS = `${SCRIPT}.launches.jsonl`;
const WERK = join(PROJ, ".werk");

// ---------------------------------------------------------------- checks
const failures: string[] = [];
/** A check that records its failure and goes on, so the report names every difference. */
function check(cond: unknown, msg: string): boolean {
  if (!cond) {
    failures.push(msg);
    console.log(`CHECK FAILED: ${msg}`);
  } else console.log(`ok: ${msg}`);
  return !!cond;
}
/** A fact that the rest of the scenario needs. */
function need(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log(`ok: ${msg}`);
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Polls until the read is truthy. Returns its value, or undefined at the deadline. */
async function soon<T>(read: () => T | Promise<T>, ms = 15000): Promise<Exclude<T, false | undefined | null | 0 | ""> | undefined> {
  const end = Date.now() + ms;
  for (;;) {
    try {
      const v = await read();
      if (v) return v as Exclude<T, false | undefined | null | 0 | "">;
    } catch {
      // a page that is not ready reads as not yet
    }
    if (Date.now() > end) return undefined;
    await sleep(50);
  }
}
async function until<T>(read: () => T | Promise<T>, what: string, ms = 15000): Promise<Exclude<T, false | undefined | null | 0 | "">> {
  const v = await soon(read, ms);
  if (!v) throw new Error(`FAIL: timed out waiting for ${what}`);
  return v;
}

// ---------------------------------------------------------------- fake agent script steps
type Step = Record<string, unknown>;
const line = (event: Record<string, unknown>): Step => ({ event });
const stream = (event: Record<string, unknown>): Step => line({ type: "stream_event", event });
const init: Step = line({ type: "system", subtype: "init", session_id: "e2e-session" });
const wait = (ms: number): Step => ({ wait: ms });
const result = (cost = 0.25, ms = 2000): Step => line({ type: "result", subtype: "success", is_error: false, total_cost_usd: cost, duration_ms: ms });
const text = (id: string, words: string): Step[] => [
  stream({ type: "message_start", message: { id } }),
  stream({ type: "content_block_start", index: 0, content_block: { type: "text" } }),
  stream({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: words } }),
  line({ type: "assistant", message: { id, content: [{ type: "text", text: words }] } }),
];
const toolCall = (id: string, name: string, input: Record<string, unknown>): Step =>
  line({ type: "assistant", message: { id: `m-${id}`, content: [{ type: "tool_use", id, name, input }] } });
const ask = (id: string, tool: string, input: unknown, reason?: string, suggestions?: unknown[]): Step => ({
  ask: { id, tool, input, ...(reason === undefined ? {} : { reason }), ...(suggestions === undefined ? {} : { suggestions }) },
});
const usageCall = (id: string, usage: Record<string, number>): Step =>
  line({ type: "assistant", message: { id, content: [{ type: "text", text: "ok" }], usage } });
const tasks = (ids: string[]): Step => line({ type: "system", subtype: "background_tasks", tasks: ids.map((id) => ({ id })) });
const play = (...replies: Step[][]) => writeFileSync(SCRIPT, JSON.stringify({ roles: { chat: { replies } } }));

const records = (): Record<string, any>[] =>
  existsSync(RECORDS)
    ? readFileSync(RECORDS, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l))
    : [];
const launches = () => records().filter((r) => r.kind === "launch");
const messages = () => records().filter((r) => r.kind === "message");
const answers = () => records().filter((r) => r.kind === "answer");
const argsOf = (launch: Record<string, any>): string[] => launch.args ?? [];
const argAfter = (args: string[], flag: string) => args[args.indexOf(flag) + 1];
const jsonl = (path: string): Record<string, any>[] =>
  existsSync(path)
    ? readFileSync(path, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l))
    : [];

// ---------------------------------------------------------------- the server
let server: ReturnType<typeof Bun.spawn> | undefined;
let url = "";
const cleanEnv = (): Record<string, string> => {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined) continue;
    if (/^(WERK_|CLAUDE|ANTHROPIC_|GIT_)/.test(k) && !["WERK_PORT_FIRST", "WERK_PORT_LAST"].includes(k)) continue;
    env[k] = v;
  }
  env.HOME = join(SCRATCH, "home");
  mkdirSync(env.HOME, { recursive: true });
  env.PATH = [join(ROOT, "testing", "fake-agent", "bin"), ...(process.env.PATH ?? "").split(delimiter)].join(delimiter);
  env.CI = "true";
  env.WERK_FAKE_SCRIPT = SCRIPT;
  env.BUN_OPTIONS = `--tsconfig-override=${ROOT}/.werk-heldout/m25_tsconfig.json`;
  return env;
};
async function startServer(): Promise<string> {
  server = Bun.spawn([process.execPath, join(S2, "chatui_core.ts"), PROJ, DIST], { cwd: PROJ, env: cleanEnv(), stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  let seen = "";
  const found = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`FAIL: werk did not start in 60 s:\n${seen}`)), 60000);
    const drain = async (stream: ReadableStream<Uint8Array>) => {
      const dec = new TextDecoder();
      for await (const chunk of stream as any) {
        seen += dec.decode(chunk, { stream: true });
        const m = /werk serving .+ at (http:\/\/\S+)/.exec(seen);
        if (m) {
          clearTimeout(timer);
          resolve(m[1] as string);
        }
      }
    };
    void drain(server!.stdout as ReadableStream<Uint8Array>);
    void drain(server!.stderr as ReadableStream<Uint8Array>);
  });
  url = found;
  return found;
}
async function stopServer(): Promise<void> {
  if (!server) return;
  const s = server;
  server = undefined;
  s.kill("SIGTERM");
  await Promise.race([s.exited, sleep(8000)]);
  s.kill("SIGKILL");
  await sleep(300);
}

let wire: { call: (u: string, op: string, input: unknown) => Promise<any> };
const api = (op: string, input: unknown = {}) => wire.call(url, op, input);
const apiError = async (op: string, input: unknown = {}): Promise<{ message: string; code: string } | undefined> => {
  try {
    await api(op, input);
    return undefined;
  } catch (e) {
    return { message: (e as Error).message, code: (e as any).code };
  }
};

// ---------------------------------------------------------------- the pane
const CARD = () => `${url}/map/checkout-retry`;
const composer = (page: Page) => page.getByRole("textbox", { name: "Message" });
const turns = (page: Page) => page.locator("[data-turn]");
async function openPane(page: Page): Promise<void> {
  await page.goto(CARD());
  await composer(page).waitFor({ timeout: 20000 });
  await until(async () => (await page.locator('[data-state="loading"]').count()) === 0, "the conversation to load");
}
async function send(page: Page, message: string): Promise<void> {
  await composer(page).fill(message);
  await composer(page).press("Enter");
}
const bodyText = (page: Page) => page.locator("[data-chat]").innerText();
async function waitText(page: Page, words: string, ms = 20000): Promise<void> {
  await until(async () => (await bodyText(page)).includes(words), `the pane to show "${words}"`, ms);
}
async function ended(page: Page, count: number, ms = 20000): Promise<void> {
  await until(async () => (await page.locator("[data-turn-end]").count()) >= count, `${count} turn end line(s)`, ms);
}
const modelText = (page: Page) => page.getByRole("button", { name: "Model" }).innerText();
const effortText = (page: Page) => page.getByRole("button", { name: "Effort" }).innerText();
async function pick(page: Page, control: "Model" | "Effort", option: string): Promise<void> {
  await page.getByRole("button", { name: control }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}
/** Picks a value in a selector and waits until a new agent has launched (the change restarts the agent when one runs). */
async function pickRestart(page: Page, control: "Model" | "Effort", option: string): Promise<void> {
  const before = launches().length;
  await pick(page, control, option);
  await until(() => launches().length > before, `a new agent launch after the ${control} change`);
}
const askBar = (page: Page, id: string) => page.locator(`[data-ask="${id}"]`);
const settingsOf = async () => (await api("chat.read", {})).settings;

async function newPage(context: BrowserContext): Promise<Page> {
  const page = await context.newPage();
  await openPane(page);
  return page;
}

// ---------------------------------------------------------------- scenarios
type Scenario = (context: BrowserContext) => Promise<void>;
const scenarios: Record<string, Scenario> = {};

scenarios["14.1"] = async (context) => {
  play(
    [init, ...text("a1", "FIRSTPART of the reply"), wait(3500), ...text("a2", "SECONDPART of the reply"), wait(3500), result(0.25, 2000)],
    [...text("b1", "THIRDREPLY to the second message"), result(0.1, 1000)],
  );
  const page = await newPage(context);
  await send(page, "Summarise the open cards");
  await waitText(page, "FIRSTPART");
  console.log("first part of the reply streams");
  await send(page, "Also list the ghosts");
  await until(async () => (await turns(page).count()) === 2, "two turns in the pane");
  const second = turns(page).nth(1);
  check((await second.locator('[data-role="message"]').innerText()).trim() === "Also list the ghosts", "the second message shows below the first reply");
  const mark = second.locator("[data-waiting]");
  check((await mark.count()) === 1 && /waits for the reply above/.test(await mark.innerText()), 'the second message shows the mark "waits for the reply above"');
  check(!(await turns(page).nth(0).locator("[data-turn-end]").count()), "the first reply still streams (no end line yet)");

  // more parts of the first reply arrive
  await waitText(page, "SECONDPART");
  const order = await page.evaluate(() =>
    Array.from(document.querySelectorAll("[data-role='message'],[data-part]")).map((el) => (el.textContent ?? "").trim()),
  );
  console.log("document order:", JSON.stringify(order));
  const at = (needle: string) => order.findIndex((t) => t.includes(needle));
  check(
    at("Summarise the open cards") >= 0 && at("Summarise the open cards") < at("FIRSTPART") && at("FIRSTPART") < at("SECONDPART") && at("SECONDPART") < at("Also list the ghosts"),
    "each part of the first reply appears under the first message and above the second message",
  );
  check(!(await second.innerText()).includes("SECONDPART") && !(await second.innerText()).includes("FIRSTPART"), "no part of the first reply lands inside the second turn");
  check((await mark.count()) === 1, "the mark is still there while the first reply streams");

  // the end line of the first reply
  const end = turns(page).nth(0).locator("[data-turn-end]");
  await until(async () => (await end.count()) === 1, "the end line of the first reply", 20000);
  const endText = (await end.innerText()).trim();
  check(/^\d+s · \$0\.25$/.test(endText), `the end line of the first reply shows its duration and cost (saw "${endText}")`);
  check(await soon(async () => (await mark.count()) === 0, 3000), "the mark under the second message goes");
  await until(async () => (await second.innerText()).includes("THIRDREPLY"), "the reply to the second message", 20000);
  const order2 = await page.evaluate(() =>
    Array.from(document.querySelectorAll("[data-role='message'],[data-part]")).map((el) => (el.textContent ?? "").trim()),
  );
  const at2 = (needle: string) => order2.findIndex((t) => t.includes(needle));
  check(at2("Also list the ghosts") >= 0 && at2("Also list the ghosts") < at2("THIRDREPLY"), "the reply to the second message appears under the second message");
};

scenarios["14.3"] = async (context) => {
  const A = "first question after a restart";
  play(
    [init, ...text("w1", "baseline reply"), result()],
    [{ stderr: "upstream hiccup: connection reset by peer" }, { crash: 1 }],
    [init, ...text("r1", "RETRYREPLY on the same session"), result()],
    [{ stderr: "Error: Not logged in - Please run /login" }, { stderr: "second line of the login output" }, { crash: 1 }],
    [init, ...text("z1", "never played"), result()],
  );
  const page = await newPage(context);
  await send(page, "warm up");
  await waitText(page, "baseline reply");
  await ended(page, 1);
  // A fresh agent that has written nothing: the effort change restarts the agent on the stored session.
  await pickRestart(page, "Effort", "medium");
  const restarted = launches().at(-1) as Record<string, any>;
  need(argsOf(restarted).includes("--resume"), "the restarted agent resumes the stored session");
  await send(page, A);
  await waitText(page, "RETRYREPLY");
  await until(() => launches().length >= 3, "a third launch (the retry)");
  await sleep(1500);
  const ls = launches();
  check(ls.length === 3, `the message ran once more: 3 launches in all (saw ${ls.length})`);
  const [, crashed, retry] = ls as Record<string, any>[];
  check(argAfter(argsOf(crashed), "--resume") === "e2e-session" && argAfter(argsOf(retry), "--resume") === "e2e-session", "the retry runs on the same session as the crashed launch");
  check(JSON.stringify(argsOf(crashed)) === JSON.stringify(argsOf(retry)), "the retry has the same arguments as the crashed launch");
  const ms = messages();
  check(ms.length === 3 && ms[1]?.text === ms[2]?.text, "the agent got the same message twice (the retry sent it again)");
  check((await turns(page).count()) === 2, "the pane shows two turns (the retry made no third turn)");
  check((await page.locator("[data-dead-line]").count()) === 0 && (await page.locator("[data-dead]").count()) === 0, "the conversation is not marked dead after the retry");
  const turnA = turns(page).nth(1);
  check((await turnA.innerText()).includes("RETRYREPLY"), "the pane shows the reply to that retry under the message");
  check((await turnA.locator("[data-turn-end]").getAttribute("data-ok")) === "true", "the retried turn ends well");
  check((await api("chat.read", {})).dead === null, "the server does not hold the conversation as dead");

  // A login error: no retry, a note under the message, the conversation is dead with the full output.
  await ended(page, 2);
  await pickRestart(page, "Effort", "high");
  const before = launches().length;
  const mBefore = messages().length;
  await send(page, "second try with a login problem");
  await until(async () => (await page.locator("[data-dead-line]").count()) === 1, "the red line of a dead conversation", 20000);
  await sleep(2500);
  check(launches().length === before, `no retry ran after the login error (launches ${before} -> ${launches().length})`);
  check(messages().length === mBefore + 1, "the agent saw the message once");
  const third = turns(page).nth(2);
  const thirdText = await third.innerText();
  console.log("third turn text:", JSON.stringify(thirdText));
  check(thirdText.includes("Your message was not delivered. Send it again."), 'the pane shows "Your message was not delivered. Send it again." under the message');
  check((await page.locator("[data-slot=chat-header] [data-dead]").count()) === 1, "the conversation is marked dead");
  const dead = (await api("chat.read", {})).dead;
  check(dead?.error?.includes("Not logged in") && dead.error.includes("second line of the login output"), "the dead mark holds the full error output");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.locator("[data-dead-line]").getByRole("button", { name: "Copy error" }).click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  check(copied.includes("Not logged in") && copied.includes("second line of the login output"), "Copy error puts the full error output on the clipboard");
};

scenarios["14.4"] = async (context) => {
  play(
    [
      init,
      ...text("a1", "HALFREPLY of A"),
      ask("q1", "Bash", { command: "ls" }, "open question"),
      tasks(["bg1", "bg2"]),
      wait(4500),
      { stderr: "kaboom: the agent fell over" },
      { stderr: "second line of the kaboom" },
      { crash: 3 },
    ],
    [init, ...text("c1", "FRESHREPLY after the restart"), result()],
  );
  const page = await newPage(context);
  await send(page, "message A");
  await waitText(page, "HALFREPLY");
  await until(async () => (await askBar(page, "q1").count()) === 1, "the open question");
  await until(async () => (await page.locator("[data-background-line]").count()) === 1, "the background line");
  await send(page, "message B");
  await until(async () => (await page.locator("[data-waiting]").count()) === 1, "the waiting mark of B");
  check(true, "message B shows the waiting mark");
  await until(async () => (await page.locator("[data-dead-line]").count()) === 1, "the red line after the crash", 25000);
  await sleep(2500);
  check(launches().length === 1, `nothing runs again (launches: ${launches().length})`);
  const tA = turns(page).nth(0);
  const tB = turns(page).nth(1);
  const endA = (await tA.locator("[data-turn-end]").innerText().catch(() => "")).trim();
  const endB = (await tB.locator("[data-turn-end]").innerText().catch(() => "")).trim();
  console.log("end of A:", endA, "| end of B:", endB);
  check(/exited before the reply/.test(endA), "the pane tells that the agent exited before the reply to A ended");
  check(/exited before this message got an answer/.test(endB), "the pane tells that the agent exited before B got an answer");
  check((await tA.locator('[data-role="message"]').innerText()).includes("message A") && (await tB.locator('[data-role="message"]').innerText()).includes("message B"), "the words of A and B stay in the thread");
  const dl = page.locator("[data-dead-line]");
  check(/The agent stopped/.test(await dl.innerText()) && (await dl.getByRole("button", { name: "Copy error" }).count()) === 1, "the pane shows a red line that the agent is dead, with a Copy error control");
  check((await composer(page).getAttribute("placeholder")) === "Your next message starts a new agent", "the composer shows the restart hint");
  check((await askBar(page, "q1").count()) === 0 && (await api("chat.asks", {})).asks.length === 0, "the open question is cleared (pane and server)");
  check((await page.locator("[data-background-line]").count()) === 0 && (await api("chat.read", {})).background === 0, "the background agent count is cleared (pane and server)");

  await send(page, "message C");
  await waitText(page, "FRESHREPLY");
  check(launches().length === 2, `a new agent started (launches: ${launches().length})`);
  check((await page.locator("[data-dead-line]").count()) === 0, "the red line goes");
  check((await page.locator("[data-dead]").count()) === 0, "the dead mark goes");
};

const SHELL_ASK = { command: "ls /etc" };
scenarios["15.1"] = async (context) => {
  play([
    init,
    toolCall("t1", "Bash", SHELL_ASK),
    ask("t1", "Bash", SHELL_ASK, "Not covered by an allow rule"),
    { await: "t1" },
    ...text("m1", "FINISHED the listing"),
    result(),
  ]);
  const page = await newPage(context);
  await send(page, "list the folder");
  const bar = askBar(page, "t1");
  await until(async () => (await bar.count()) === 1, "the question");
  await sleep(1200);
  check((await page.locator("[data-turn-end]").count()) === 0, "the turn does not finish while the question is open");
  check((await bar.locator("[data-ask-tool]").innerText()) === "Bash", "the question shows the tool name");
  const callBox = bar.locator("pre[data-ask-call]");
  check((await callBox.count()) === 1 && (await callBox.innerText()).includes("ls /etc"), "the whole call shows in a code block");
  check((await bar.locator("[data-ask-reason]").innerText()).includes("Not covered by an allow rule"), "the question shows the reason Claude Code gave");
  check((await bar.getByRole("button", { name: "Allow once" }).count()) === 1 && (await bar.getByRole("button", { name: "Deny" }).count()) === 1, "the buttons Allow once and Deny are shown");
  check((await bar.getByRole("button", { name: /Always allow/ }).count()) === 0, "the button Always allow is not shown (no rule suggested)");

  // Hold the answer a moment, so that the disabled state can be seen before the bar goes.
  await page.route("**/api/chat.answer", async (route) => {
    await sleep(1500);
    await route.continue();
  });
  await bar.getByRole("button", { name: "Allow once" }).click();
  check(await soon(async () => (await bar.getByRole("button", { name: "Allow once" }).isDisabled()) && (await bar.getByRole("button", { name: "Deny" }).isDisabled()), 1200), "the question bar is disabled after the click");
  check(await soon(async () => (await bar.count()) === 0, 8000), "the question bar is removed");
  await waitText(page, "FINISHED");
  const outputs = await page.locator("[data-call] pre").allTextContents();
  console.log("call blocks:", JSON.stringify(outputs));
  check(outputs.some((o) => o.trim() === "ok"), "the tool ran and its result appears in the conversation");
  const log = jsonl(join(WERK, "ask-log.jsonl"));
  console.log("ask log:", JSON.stringify(log));
  check(log.length === 1, `the ask log gets one new line (saw ${log.length})`);
  const l = log[0] ?? {};
  check(l.tool === "Bash" && JSON.stringify(l.call) === JSON.stringify(SHELL_ASK) && l.reason === "Not covered by an allow rule" && l.decision === "allow", "the line holds the tool, the call, the reason and the decision allow");
  check(answers().length === 1 && answers()[0]?.allow === true, "the agent received one allow");
};

scenarios["15.2"] = async (context) => {
  play([
    init,
    toolCall("t1", "Bash", SHELL_ASK),
    ask("t1", "Bash", SHELL_ASK, "Not covered by an allow rule"),
    { await: "t1" },
    ...text("m1", "WENTON without the tool"),
    result(),
  ]);
  const p1 = await newPage(context);
  const p2 = await newPage(context);
  await send(p1, "list the folder");
  await until(async () => (await askBar(p1, "t1").count()) === 1 && (await askBar(p2, "t1").count()) === 1, "the question in both pages");
  check(true, "both pages show the question");
  await askBar(p1, "t1").getByRole("button", { name: "Deny" }).click();
  check(await soon(async () => (await askBar(p1, "t1").count()) === 0 && (await askBar(p2, "t1").count()) === 0, 8000), "the question disappears from both pages");
  await waitText(p1, "WENTON");
  await until(() => answers().length === 1, "the agent to receive the refusal");
  check(answers()[0]?.allow === false, "the agent receives the refusal");
  const outputs = await p1.locator("[data-call] pre").allTextContents();
  check(!outputs.some((o) => o.trim() === "ok"), "the tool did not run (no ok result)");
  check((await p1.locator("[data-turn-end]").getAttribute("data-ok")) === "true", "the turn goes on and ends");

  // A second answer for the same question, sent from the second page.
  const second = await p2.evaluate(async () => {
    const token = document.querySelector('meta[name="werk-token"]')?.getAttribute("content") ?? "";
    const r = await fetch("/api/chat.answer", { method: "POST", headers: { "content-type": "application/json", "x-werk-token": token }, body: JSON.stringify({ id: "t1", decision: "allow" }) });
    return { status: r.status, body: await r.json() };
  });
  console.log("second answer:", JSON.stringify(second));
  check(second.body?.ok === false && second.status >= 400, `the second answer is refused (status ${second.status}, ${JSON.stringify(second.body)})`);
  await sleep(1500);
  check(answers().length === 1, `the agent receives no second answer (answers: ${answers().length})`);
  const log = jsonl(join(WERK, "ask-log.jsonl"));
  check(log.length === 1 && log[0]?.decision === "deny", `the ask log has only one line, with the decision deny (${JSON.stringify(log.map((x) => x.decision))})`);
};

const SUGGEST = [{ type: "addRules", behavior: "allow", rules: [{ toolName: "Bash", ruleContent: "ls:*" }], destination: "session" }];
scenarios["15.3"] = async (context) => {
  play(
    [init, toolCall("t1", "Bash", { command: "ls /etc" }), ask("t1", "Bash", { command: "ls /etc" }, "Not covered by a rule", SUGGEST), { await: "t1" }, ...text("m1", "RAN the first call"), result()],
    [...text("m2", "RAN the second call with no question"), result()],
    [init, toolCall("t2", "Bash", { command: "ls /usr" }), ask("t2", "Bash", { command: "ls /usr" }, "Not covered by a rule", SUGGEST), { await: "t2" }, ...text("m3", "RAN the other conversation"), result()],
  );
  const page = await newPage(context);
  await send(page, "list the folder");
  const bar = askBar(page, "t1");
  await until(async () => (await bar.count()) === 1, "the question");
  const always = bar.getByRole("button", { name: /Always allow/ });
  check((await always.count()) === 1 && (await always.innerText()).includes("Bash(ls:*)"), `the question shows an Always allow button that displays the suggested rule (saw "${await always.innerText().catch(() => "none")}")`);
  await always.click();
  await waitText(page, "RAN the first call");
  check((await page.locator("[data-call] pre").allTextContents()).some((o) => o.trim() === "ok"), "the tool ran and its result appears in the conversation");
  const log = jsonl(join(WERK, "ask-log.jsonl"));
  console.log("ask log:", JSON.stringify(log));
  check(log.length === 1 && log[0]?.decision === "always" && JSON.stringify(log[0]?.rules) === JSON.stringify(["Bash(ls:*)"]), "the ask log gets a line with the decision always and the added rule");
  check(answers().length === 1 && answers()[0]?.allow === true && JSON.stringify(answers()[0]?.permissions ?? null).includes("ls:*"), "the agent got the allow with the rule as a permission update");
  await ended(page, 1);

  // The agent of this conversation restarts; the next message makes the same kind of call.
  await pickRestart(page, "Effort", "medium");
  const restarted = launches().at(-1) as Record<string, any>;
  const tools = argAfter(argsOf(restarted), "--allowedTools") ?? "";
  check(tools.split(",").includes("Bash(ls:*)"), `the restarted agent starts with the rule in its allowed tools (${tools})`);
  await send(page, "list another folder");
  await waitText(page, "RAN the second call");
  check((await page.locator("[data-ask]").count()) === 0, "the call runs without a question in the pane");
  const allow = existsSync(join(WERK, "allow.json")) ? readFileSync(join(WERK, "allow.json"), "utf8") : "";
  console.log("allow.json:", allow.replace(/\s+/g, " "));
  check(allow.split("Bash(ls:*)").length - 1 === 1, "the rule appears only once in the local allow file");
  let parsed: any = {};
  try {
    parsed = JSON.parse(allow);
  } catch {}
  check(Array.isArray(parsed?.chat?.rules) && parsed.chat.rules.includes("Bash(ls:*)"), "the allow file holds the rule for this conversation");

  // A different conversation: its agent makes the same kind of call and the pane asks.
  await ended(page, 2);
  const before = launches().length;
  await api("chat.send", { message: "hello from another conversation", conversation: "other" });
  const asks = await soon(async () => (await api("chat.asks", {})).asks.find((a: any) => a.id === "t2"), 15000);
  check(!!asks && asks.conversation === "other", "a different conversation asks a question for the same kind of call (server)");
  const other = launches().slice(before).at(-1) as Record<string, any> | undefined;
  check(!!other && !(argAfter(argsOf(other), "--allowedTools") ?? "").split(",").includes("Bash(ls:*)"), "the agent of the different conversation starts without the rule");
  await page.reload();
  await composer(page).waitFor();
  await sleep(1500);
  check((await askBar(page, "t2").count()) === 1, "the pane shows the question of the different conversation after it reads the open questions");
};

scenarios["15.4"] = async (context) => {
  mkdirSync(WERK, { recursive: true });
  writeFileSync(join(WERK, "allow.json"), "this is {not valid json ]]");
  play(
    [init, ...text("m1", "FIRSTREPLY"), result()],
    [init, toolCall("t1", "Bash", { command: "ls /etc" }), ask("t1", "Bash", { command: "ls /etc" }, "Not covered by a rule"), { await: "t1" }, ...text("m2", "AFTERASK"), result()],
  );
  const page = await newPage(context);
  check((await page.locator('[data-state="failed"]').count()) === 0, "the conversation opens without an error");
  await send(page, "start the agent");
  await waitText(page, "FIRSTREPLY");
  await ended(page, 1);
  await pickRestart(page, "Effort", "medium");
  const defaults = "Read,Edit,Write,Glob,Grep,Bash(werk:*),Bash(bun:*),Bash(node:*),Bash(python3:*)";
  check(argAfter(argsOf(launches().at(-1) as Record<string, any>), "--allowedTools") === defaults, "the restarted agent starts with the default tools only (a broken allow file counts as no choices)");
  await send(page, "make a call");
  const bar = askBar(page, "t1");
  const shown = await soon(async () => (await bar.count()) === 1, 15000);
  check(!!shown, "the pane asks the question as normal");
  check((await page.locator('[data-state="failed"]').count()) === 0 && (await page.locator("[data-dead-line]").count()) === 0 && (await page.locator("[data-toast]").count()) === 0, "no error, dead line or toast shows");
  check((await bar.getByRole("button", { name: "Allow once" }).count()) === 1, "the question has its normal buttons");
  check((await api("chat.asks", {})).asks.length === 1, "the server holds the question");
};

const FORM = [
  {
    question: "Which stores should it support?",
    header: "Stores",
    multiSelect: true,
    options: [
      { label: "File", description: "One file on disk" },
      { label: "Database", description: "A SQL database" },
      { label: "Memory", description: "Only in memory" },
    ],
  },
];
scenarios["15.5"] = async (context) => {
  const FORM2 = [{ question: "Keep the old format?", header: "Format", multiSelect: false, options: [{ label: "Yes", description: "Keep it" }, { label: "No", description: "Drop it" }] }];
  play(
    [init, ask("q1", "AskUserQuestion", { questions: FORM }), wait(3000), ...text("m1", "NEWMESSAGE arrives while the form is open"), { await: "q1" }, ...text("m2", "THANKS for the answer"), result()],
    [ask("q2", "AskUserQuestion", { questions: FORM2 }), { await: "q2" }, ...text("m3", "UNDERSTOOD the refusal"), result()],
  );
  const page = await newPage(context);
  await send(page, "ask me something");
  const form = askBar(page, "q1");
  await until(async () => (await form.count()) === 1, "the question form");
  const opts = form.locator("[data-option]");
  const optTexts = (await opts.allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim());
  console.log("options:", JSON.stringify(optTexts));
  check(optTexts.length === 3, "the form shows three options");
  check(optTexts[0]?.startsWith("A File") && optTexts[1]?.startsWith("B Database") && optTexts[2]?.startsWith("C Memory"), "the options are lettered");
  check(optTexts[0]?.includes("One file on disk") && optTexts[1]?.includes("A SQL database") && optTexts[2]?.includes("Only in memory"), "each option shows its description");
  check((await form.getByPlaceholder("Something else").count()) === 1, "the form has one free-text row");
  check((await form.getByRole("button", { name: "Submit answer" }).count()) === 1 && (await form.getByRole("button", { name: "Decline" }).count()) === 1, "the pane has the buttons Submit answer and Decline");
  // Start to fill the form, then let a new message arrive.
  await opts.nth(0).locator("input").check();
  await waitText(page, "NEWMESSAGE");
  check(await opts.nth(0).locator("input").isChecked(), "the pick is still in the form after the page redraws for a new message");
  check((await askBar(page, "q1").count()) === 1, "the form is still open");
  await opts.nth(1).locator("input").check();
  await form.getByRole("button", { name: "Submit answer" }).click();
  await waitText(page, "THANKS");
  await ended(page, 1);
  const got = answers();
  console.log("answers:", JSON.stringify(got));
  check(got.length === 1, "the agent receives one answer");
  check(got[0]?.text === 'For "Which stores should it support?": File, Database', `the agent receives one line in the form: For "<question>": <first label>, <second label> (saw ${JSON.stringify(got[0]?.text)})`);
  check((await page.locator("[data-turn-end]").getAttribute("data-ok")) === "true" && (await page.locator("[data-toast]").count()) === 0 && (await page.locator("[data-dead-line]").count()) === 0, "the pane shows the result as a normal reply, not as an error");
  const log1 = jsonl(join(WERK, "ask-log.jsonl"));
  check(log1.length === 1 && log1[0]?.decision === "answer", `the ask log gets one line with the decision answer (${JSON.stringify(log1.map((x) => x.decision))})`);

  // Another question, declined.
  await send(page, "ask me another thing");
  const form2 = askBar(page, "q2");
  await until(async () => (await form2.count()) === 1, "the second question form");
  await form2.getByRole("button", { name: "Decline" }).click();
  await waitText(page, "UNDERSTOOD");
  const log2 = jsonl(join(WERK, "ask-log.jsonl"));
  check(log2.length === 2 && log2[1]?.decision === "deny", `the question is refused and the ask log gets a line with the decision deny (${JSON.stringify(log2.map((x) => x.decision))})`);
  check(answers().length === 2 && answers()[1]?.allow === false, "the agent received the refusal");
  check((await askBar(page, "q2").count()) === 0, "the second form is gone");
};

const SONNET = "claude-sonnet-5-5[1m]";
const OPUS = "claude-opus-5-5";
scenarios["31.1"] = async (context) => {
  play([init, ...text("m1", "FIRSTREPLY"), result()], [init, ...text("m2", "AFTERSWITCH"), result()]);
  const page = await newPage(context);
  const modelTitle = await page.getByRole("button", { name: "Model" }).getAttribute("title");
  console.log("model selector shows:", JSON.stringify(await modelText(page)), "title:", JSON.stringify(modelTitle));
  check(/Sonnet/.test(await modelText(page)) && /Opus advisor/.test(modelTitle ?? ""), `the model selector shows the Sonnet choice with the Opus advisor (label: "${modelTitle}")`);
  check((await effortText(page)).includes("high"), "the effort selector shows high");
  await send(page, "hello");
  await waitText(page, "FIRSTREPLY");
  await ended(page, 1);
  const sessions = readFileSync(join(WERK, "chat", "chat.session"), "utf8").trim();
  await pickRestart(page, "Model", "Opus");
  check((await modelText(page)).includes("Opus"), "the model selector shows Opus");
  check((await effortText(page)).includes("medium"), "the effort selector shows medium");
  const a1 = argsOf(launches().at(-1) as Record<string, any>);
  check(argAfter(a1, "--model") === OPUS && argAfter(a1, "--resume") === sessions, `the agent restarts on the same session using ${OPUS} (${JSON.stringify(a1.filter((x) => /claude|e2e|medium/.test(x)))})`);
  check(argAfter(a1, "--effort") === "medium", "the restarted agent runs at medium effort");
  check((await turns(page).count()) === 1 && (await bodyText(page)).includes("FIRSTREPLY"), "the chat still shows the earlier messages");
  check((await page.locator("[data-dead-line]").count()) === 0 && (await page.locator("[data-dead]").count()) === 0 && (await page.locator("[data-toast]").count()) === 0 && !/exited/.test(await bodyText(page)), "the chat shows no crash message");

  await pickRestart(page, "Effort", "max");
  check((await effortText(page)).includes("max"), "the effort selector shows max");
  const a2 = argsOf(launches().at(-1) as Record<string, any>);
  check(argAfter(a2, "--resume") === sessions && argAfter(a2, "--effort") === "max" && argAfter(a2, "--model") === OPUS, "the agent restarts again on the same session at max effort");
  check((await page.locator("[data-dead-line]").count()) === 0, "still no crash message after the effort change");

  // Stop and start the server again.
  await page.close();
  const launchesBefore = launches().length;
  await stopServer();
  await startServer();
  const page2 = await newPage(context);
  check((await modelText(page2)).includes("Opus"), `after a restart the model selector shows Opus (saw "${await modelText(page2)}")`);
  check((await effortText(page2)).includes("max"), `after a restart the effort selector shows max (saw "${await effortText(page2)}")`);
  const s = await settingsOf();
  check(s.model === OPUS && s.advisor === null && s.effort === "max", `the saved settings are Opus at max (${JSON.stringify(s)})`);
  check(launches().length === launchesBefore, "no message was sent and no agent started on the way");
  // And a message after the restart goes on with the saved choice on the same session.
  await send(page2, "after the restart");
  await waitText(page2, "AFTERSWITCH");
  const a3 = argsOf(launches().at(-1) as Record<string, any>);
  check(argAfter(a3, "--model") === OPUS && argAfter(a3, "--effort") === "max" && argAfter(a3, "--resume") === sessions, "the next message runs on Opus at max on the same session");
};
void SONNET;

scenarios["31.2"] = async (context) => {
  play([init, ...text("a1", "PARTONE"), wait(4500), ...text("a2", "PARTTWO"), result()]);
  const page = await newPage(context);
  await send(page, "go");
  await waitText(page, "PARTONE");
  const modelBtn = page.getByRole("button", { name: "Model" });
  const effortBtn = page.getByRole("button", { name: "Effort" });
  check(await modelBtn.isDisabled(), "the model selector is disabled while the reply streams");
  check(await effortBtn.isDisabled(), "the effort selector is disabled while the reply streams");
  await page.locator('[data-slot="context-pie"]').click();
  const clear = page.getByRole("button", { name: "Clear context" });
  check(await clear.isDisabled(), "the Clear context button is disabled while the reply streams");
  await page.keyboard.press("Escape");
  await sleep(200);

  const refused = await apiError("chat.model", { model: OPUS, advisor: null });
  console.log("switch during the open turn:", JSON.stringify(refused));
  check(!!refused, "the server refuses a model switch during the open turn");
  const refusedEffort = await apiError("chat.effort", { effort: "max" });
  check(!!refusedEffort, "the server refuses an effort change during the open turn");
  const refusedClear = await apiError("chat.clear", {});
  check(!!refusedClear, "the server refuses a clear during the open turn");
  const s = await settingsOf();
  check(s.model === SONNET && s.advisor === OPUS && s.effort === "high", `the conversation still runs Sonnet with the Opus advisor at high (${JSON.stringify(s)})`);
  check(launches().length === 1, "no restart happened");
  check((await modelText(page)).includes("Sonnet") && (await effortText(page)).includes("high"), "the selectors still show Sonnet and high");
  check((await turns(page).count()) === 1 && (await page.locator("[data-turn-end]").count()) === 0, "the reply goes on");

  await waitText(page, "PARTTWO");
  await ended(page, 1);
  check(await soon(async () => !(await modelBtn.isDisabled()) && !(await effortBtn.isDisabled()), 5000), "the model and effort selectors are enabled again");
  await page.locator('[data-slot="context-pie"]').click();
  check(await soon(async () => !(await clear.isDisabled()), 3000), "the Clear context button is enabled again");
  await page.keyboard.press("Escape");
  await sleep(200);
  await pick(page, "Model", "Opus");
  check(await soon(async () => (await modelText(page)).includes("Opus"), 8000), "the person can pick Opus");
  check(await soon(async () => (await effortText(page)).includes("medium"), 8000), "the effort selector shows medium");
};

scenarios["31.3"] = async (context) => {
  const call = (id: string, usage: Record<string, number>) => usageCall(id, usage);
  play([init, call("u1", { input_tokens: 50000, output_tokens: 1000 }), ...text("m1", "THE REPLY"), call("u2", { input_tokens: 100000, output_tokens: 50000, cache_read_input_tokens: 200000, cache_creation_input_tokens: 50000 }), result()]);
  let page = await newPage(context);
  const pie = () => page.locator('[data-slot="context-pie"]');
  const s0 = await settingsOf();
  check(s0.fill === 0 && s0.window === 1_000_000, `a conversation with no turn has an empty fill over a window of one million tokens (${JSON.stringify(s0)})`);
  check((await pie().getAttribute("aria-label")) === "Context 0% full", "the pie shows an empty fill");
  check((await pie().getAttribute("data-band")) === "blue", "the empty pie is blue");
  await send(page, "hello");
  await waitText(page, "THE REPLY");
  await ended(page, 1);
  check(await soon(async () => (await pie().getAttribute("data-band")) === "yellow", 5000), "the pie is yellow after the turn");
  await pie().click();
  check((await page.locator('[data-slot="context-percent"]').innerText()).trim() === "40%", `the popover shows 40 percent (saw ${await page.locator('[data-slot="context-percent"]').innerText()})`);
  await page.keyboard.press("Escape");
  const s1 = await settingsOf();
  check(s1.fill === 400000, `the saved fill is the 400000 tokens of the latest call (saw ${s1.fill})`);

  await page.close();
  await stopServer();
  const before = launches().length;
  await startServer();
  page = await newPage(context);
  check((await pie().getAttribute("data-band")) === "yellow", "after a restart the pie is yellow before any message is sent");
  await pie().click();
  check((await page.locator('[data-slot="context-percent"]').innerText()).trim() === "40%", "after a restart the popover shows 40 percent");
  await page.keyboard.press("Escape");
  await sleep(200);
  check(launches().length === before, "no message was sent");

  await pick(page, "Model", "Opus");
  await until(async () => (await settingsOf()).window === 200000, "the window of Opus");
  const s2 = await settingsOf();
  check(s2.window === 200000, `after Opus the pie counts its window as two hundred thousand tokens (saw ${s2.window})`);
  await pie().click();
  const pct = (await page.locator('[data-slot="context-percent"]').innerText()).trim();
  check(pct === "100%", `the pie shows the old fill over the new window: 400000 of 200000 (saw ${pct})`);
};

scenarios["31.4"] = async (context) => {
  const fill = (id: string, n: number) => usageCall(id, { input_tokens: n });
  play(
    [init, fill("u1", 100000), ...text("m1", "REPLYONE"), result()],
    [fill("u2", 200000), ...text("m2", "REPLYTWO"), result()],
    [fill("u3", 300000), ...text("m3", "REPLYTHREE"), result()],
    [init, ...text("m4", "REPLYFOUR in a clean context"), result()],
  );
  const p1 = await newPage(context);
  const p2 = await newPage(context);
  // A choice that differs from the default, so that "from before" means something.
  await pick(p1, "Model", "Opus");
  await until(async () => (await settingsOf()).model === OPUS, "the model switch");
  await pick(p1, "Effort", "max");
  await until(async () => (await settingsOf()).effort === "max", "the effort change");
  for (const [i, words] of [["one", "REPLYONE"], ["two", "REPLYTWO"], ["three", "REPLYTHREE"]] as const) {
    await send(p1, `message ${i}`);
    await waitText(p1, words);
    await ended(p1, ["one", "two", "three"].indexOf(i) + 1);
  }
  await until(async () => (await turns(p2).count()) === 3, "three turns in the second page");
  const chatPath = join(WERK, "chat", "chat.jsonl");
  const before = readFileSync(chatPath, "utf8");
  const linesBefore = before.split("\n").filter(Boolean).length;
  check(/message one/.test(before) && /REPLYTHREE/.test(before), "the chat log holds the three messages and replies");
  const sBefore = await settingsOf();
  check(sBefore.fill === 300000, `the pie holds a fill before the clear (${sBefore.fill})`);

  await p1.locator('[data-slot="context-pie"]').click();
  await p1.getByRole("button", { name: "Clear context" }).click();
  check(await soon(async () => (await turns(p1).count()) === 0 && (await turns(p2).count()) === 0, 8000), "the chat is empty in both pages");
  for (const [n, page] of [["first", p1], ["second", p2]] as const) {
    check((await modelText(page)).includes("Opus") && (await effortText(page)).includes("max"), `the model and effort selectors show Opus and max in the ${n} page`);
    check((await page.locator('[data-slot="context-pie"]').getAttribute("aria-label")) === "Context 0% full", `the pie is empty in the ${n} page`);
  }
  const sAfter = await settingsOf();
  check(sAfter.model === OPUS && sAfter.effort === "max" && sAfter.fill === 0, `the settings keep the model and effort with an empty fill (${JSON.stringify(sAfter)})`);

  await p1.reload();
  await composer(p1).waitFor();
  await sleep(1500);
  check((await turns(p1).count()) === 0 && (await p1.locator('[data-state="empty"]').count()) === 1, "after a reload of the first page the chat is still empty");
  await p2.reload();
  await composer(p2).waitFor();
  await sleep(1500);
  check((await turns(p2).count()) === 0 && (await p2.locator('[data-state="empty"]').count()) === 1, "after a reload of the second page the chat is still empty");
  const after = readFileSync(chatPath, "utf8");
  const linesAfter = after.split("\n").filter(Boolean).length;
  check(linesAfter >= linesBefore && after.startsWith(before.trimEnd()) && /message one/.test(after) && /REPLYTHREE/.test(after), `the saved chat log still holds every earlier line (${linesBefore} -> ${linesAfter})`);

  const nLaunches = launches().length;
  await send(p1, "a new message");
  await waitText(p1, "REPLYFOUR");
  await ended(p1, 1);
  const last = argsOf(launches().at(-1) as Record<string, any>);
  check(!last.includes("--resume"), `the agent starts an empty context (no --resume; launches ${nLaunches} -> ${launches().length})`);
  check((await turns(p1).count()) === 1, "the chat shows only the new message and its reply");
  check((await p1.locator("[data-role=message]").innerText()).includes("a new message"), "the one turn is the new message");
  await until(async () => (await turns(p2).count()) === 1, "the new turn in the second page");
};

// ---------------------------------------------------------------- run
const run = scenarios[scenario];
if (!run) {
  console.log(`FAIL: no scenario ${scenario}`);
  process.exit(2);
}
wire = (await import(`${ROOT}/core/program/src/wire-client.ts`)) as typeof wire;
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
let code = 0;
try {
  await startServer();
  console.log("server at", url);
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await run(context);
  if (failures.length > 0) {
    console.log(`\nFAIL: ${failures.length} check(s) failed:`);
    for (const f of failures) console.log(`  - ${f}`);
    code = 1;
  }
} catch (error) {
  console.log(String((error as Error).stack ?? error));
  if (failures.length > 0) for (const f of failures) console.log(`  - ${f}`);
  code = 1;
} finally {
  await browser?.close().catch(() => undefined);
  await stopServer();
}
process.exit(code);
