// Browser scenarios for the chat steps (14, 23, 30): a real werk server on a copy of the base project, the fake agent as the chat agent, Playwright.
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { cleanEnv } from "../testing/env/src/clean-env.ts";
import { init, result, text, tool, wait } from "../e2e/support/replies.ts";

const root = process.env.WERK_ROOT as string;
const here = process.env.WERK_HERE as string;
const work = process.env.WERK_WORK as string;
const dist = process.env.WERK_DIST as string;
const id = process.argv[2] as string;
const agentDir = join(root, "testing", "fake-agent", "bin");
const T = 15000;

function check(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`);
}

const scratch = mkdtempSync(join(tmpdir(), "hbD1-"));
const scriptPath = join(scratch, "script.json");
let core: ChildProcess | undefined;
let browser: Browser | undefined;

/** Runs this checkout's own command line in the project (as the person does in a shell). */
function werk(...args: string[]): string {
  const done = Bun.spawnSync([process.execPath, join(root, "core/program/src/cli.ts"), ...args], { cwd: work, env: process.env as Record<string, string> });
  const out = `${done.stdout}${done.stderr}`;
  if (done.exitCode !== 0) throw new Error(`werk ${args.join(" ")} failed: ${out}`);
  return out;
}

function play(...replies: unknown[][]) {
  writeFileSync(scriptPath, JSON.stringify({ roles: { chat: { replies } } }));
}

async function startCore(): Promise<string> {
  const env = cleanEnv(process.env, { home: join(scratch, "home"), agentDir, keep: ["WERK_PORT_FIRST", "WERK_PORT_LAST"] });
  env.WERK_FAKE_SCRIPT = scriptPath;
  env.BUN_OPTIONS = process.env.BUN_OPTIONS as string;
  core = spawn(process.execPath, [join(here, "hb_core.ts"), work, dist], { env, stdio: ["ignore", "pipe", "pipe"] });
  let seen = "";
  return await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`the server did not start:\n${seen}`)), 30000);
    const on = (c: Buffer) => {
      seen += c.toString();
      const f = /werk serving .+ at (http:\/\/\S+)/.exec(seen)?.[1];
      if (f) {
        clearTimeout(timer);
        resolve(f);
      }
    };
    core?.stdout?.on("data", on);
    core?.stderr?.on("data", on);
    core?.on("exit", (code) => reject(new Error(`the server exited with ${code}:\n${seen}`)));
  });
}

type Rec = { kind: string; text?: string; ask?: string; allow?: boolean };
const records = (): Rec[] => {
  const p = `${scriptPath}.launches.jsonl`;
  if (!existsSync(p)) return [];
  return readFileSync(p, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Rec);
};
const messages = () => records().filter((r) => r.kind === "message");

const composer = (page: Page) => page.getByRole("textbox", { name: "Message" });
async function send(page: Page, message: string) {
  await composer(page).fill(message);
  await composer(page).press("Enter");
}
const ends = (page: Page) => page.locator("[data-turn-end]");

function seedCheckout() {
  werk("add", "checkout-retry", "--title", "Checkout retries", "--why", "A failed payment is tried again, twice.", "--parent", "what", "--status", "open", "--who", "you");
  werk("add", "retry-limit", "--title", "Retry limit", "--why", "Two tries are enough.", "--parent", "checkout-retry", "--status", "open", "--who", "me");
  werk("add", "pay-gateway", "--title", "Pay gateway", "--why", "One gateway takes the payments.", "--parent", "what", "--status", "open", "--who", "me");
  werk("link", "checkout-retry", "pay-gateway", "--type", "depends_on", "--why", "the retry calls the gateway");
  for (const c of ["checkout-retry", "retry-limit", "pay-gateway"]) werk("accept", c, "--actor", "you");
}

async function expectEq(read: () => Promise<string>, want: RegExp | string, what: string) {
  const end = Date.now() + T;
  let got = "";
  while (Date.now() < end) {
    got = await read();
    if (typeof want === "string" ? got === want : want.test(got)) return;
    await Bun.sleep(100);
  }
  throw new Error(`FAIL: ${what}: wanted ${want}, saw ${JSON.stringify(got)}`);
}
async function until(cond: () => Promise<boolean> | boolean, what: string, ms = T) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await cond()) return;
    await Bun.sleep(100);
  }
  throw new Error(`FAIL: timed out: ${what}`);
}
const count = (page: Page, sel: string) => page.locator(sel).count();

async function scenario(url: string, ctx: BrowserContext, page: Page) {
  const headerText = () => page.locator("[data-turn-text]").first().innerText();
  switch (id) {
    case "14.2": {
      seedCheckout();
      play([init, ...text("m1", "Three tries."), result()], [init, ...text("m2", "Logged."), result()], [init, ...text("m3", "It needs the gateway."), result()]);
      await page.goto(`${url}/map/checkout-retry`);
      await send(page, "Make it three tries");
      await until(async () => (await count(page, "[data-turn-end]")) === 1, "first turn ends");
      const first = messages()[0]?.text ?? "";
      console.log("TURN 1 TEXT:", JSON.stringify(first));
      check(first.startsWith("[the map is now at #checkout-retry — Checkout retries]"), "turn 1 does not start with the id and title");
      for (const label of ["kind: ", "status: ", "who decides: ", "why: ", "children: ", "depends_on: "])
        check(first.split("\n").some((l) => l.startsWith(label)), `turn 1 has no line "${label}"`);
      check(first.includes("#retry-limit"), "children line lacks the sub-card");
      check(first.includes("#pay-gateway"), "depends_on line lacks the target");
      check(first.includes("Make it three tries"), "turn 1 lacks the message");
      await send(page, "And log each try");
      await until(async () => (await count(page, "[data-turn-end]")) === 2, "second turn ends");
      const second = messages()[1]?.text ?? "";
      console.log("TURN 2 TEXT:", JSON.stringify(second));
      check(second.startsWith("[still on #checkout-retry — Checkout retries]"), "turn 2 does not start with the one-line reminder");
      check(!second.split("\n").some((l) => /^(kind|status|who decides|why|children|depends_on): /.test(l)), "turn 2 holds a card block");
      await page.goto(`${url}/map/pay-gateway`);
      await send(page, "What does this card need?");
      await until(async () => (await count(page, "[data-turn-end]")) >= 1 && messages().length === 3, "third message reaches the agent");
      const third = messages()[2]?.text ?? "";
      console.log("TURN 3 TEXT:", JSON.stringify(third));
      check(third.startsWith("[the map is now at #pay-gateway — Pay gateway]"), "turn 3 does not name the new card");
      check(third.includes("\nkind: ") && third.includes("\nwhy: One gateway takes the payments."), "turn 3 lacks the whole block");
      return;
    }
    case "14.5": {
      play([init, ...text("m1", "The plan is on the map."), result()]);
      await page.goto(`${url}/map`);
      await send(page, "What is the plan?");
      await until(() => messages().length === 1, "message reaches the agent");
      const t = messages()[0]?.text ?? "";
      console.log("TURN TEXT:", JSON.stringify(t));
      check(t.startsWith("[the map is now at #what — What "), "turn does not start with the block head of #what");
      check(t.includes("\nstatus: decided"), "turn lacks the status line of #what");
      check(t.includes("What is the plan?"), "turn lacks the message");
      return;
    }
    case "14.6": {
      werk("add", "gone-card", "--title", "A card that goes", "--why", "It will be removed.", "--parent", "what", "--status", "open", "--who", "me");
      werk("accept", "gone-card", "--actor", "you");
      console.log(werk("remove", "gone-card"));
      try { console.log(werk("accept", "gone-card", "--actor", "you")); } catch (e) { console.log("accept of removal:", String(e).slice(0, 200)); }
      console.log(werk("show", "what"));
      play([init, ...text("m1", "It was removed from the map."), result()]);
      await page.goto(`${url}/map/gone-card`);
      await send(page, "Why did it vanish?");
      await until(() => messages().length === 1, "message reaches the agent");
      const t = messages()[0]?.text ?? "";
      console.log("TURN TEXT:", JSON.stringify(t));
      check(t.includes("#gone-card") && t.includes("the map holds no card with this id"), "agent line does not name the id and say the map holds no card");
      await until(async () => (await count(page, "[data-turn-end]")) === 1, "turn ends");
      const shown = await page.locator("[data-turn]").first().innerText();
      check(shown.includes("It was removed from the map."), `the pane does not show the reply: ${shown}`);
      return;
    }
    case "23.1": {
      seedCheckout();
      play([init, ...text("m1", "Three tries, **as** asked.", 2500), result(0.25, 2000)]);
      await page.goto(`${url}/map/checkout-retry`);
      await page.locator('[data-state="empty"]').waitFor({ timeout: T });
      check((await page.getByRole("button", { name: "Explain this card" }).count()) === 1, "no starter button");
      await send(page, "Make it three tries");
      const turn = page.locator("[data-turn]").first();
      await turn.locator('[data-role="message"]').waitFor({ timeout: T });
      check((await turn.locator('[data-role="message"]').innerText()).includes("Make it three tries"), "message not in the log");
      await until(async () => (await count(page, ".animate-pulse[data-pulse]")) === 1, "pulsing dot");
      await expectEq(headerText, /^(thinking|running a tool|writing) · \d+s · \d+ tokens$/, "header row while running");
      await expectEq(async () => (await turn.locator('[data-part="streaming"]').count() ? await turn.locator('[data-part="streaming"]').innerText() : ""), /Three tries/, "streaming reply");
      await until(async () => (await turn.locator('[data-part="text"] strong').count()) === 1, "reply Markdown rendered (strong) at the end");
      check((await turn.locator('[data-part="text"] strong').innerText()) === "as", "strong text wrong");
      await expectEq(async () => await turn.locator("[data-turn-end]").innerText().catch(() => ""), "2s · $0.25", "end line of the turn");
      await expectEq(headerText, "2s · $0.25", "header row at the end");
      check((await count(page, '[data-state="empty"]')) === 0, "starters still show");
      check((await page.getByRole("button", { name: "Explain this card" }).count()) === 0, "starter button still shows");
      return;
    }
    case "23.2": {
      seedCheckout();
      play([init, ...text("a1", "part one"), wait(2500), ...text("a2", "part two"), result()], [...text("b1", "for the second"), result()]);
      await page.goto(`${url}/map/checkout-retry`);
      await send(page, "Summarise the open cards");
      await expectEq(async () => await page.locator("[data-turn]").first().innerText(), /part one/, "first reply streaming");
      await send(page, "Also list the ghosts");
      const second = page.locator("[data-turn]").nth(1);
      await expectEq(async () => await second.innerText(), /waits for the reply above/, "second message waits");
      await expectEq(async () => await page.locator("[data-turn]").first().innerText(), /part two/, "late part of the first reply");
      check(!(await second.innerText()).includes("part two"), "late part landed under the second message");
      await expectEq(async () => await second.innerText(), /for the second/, "second reply streams");
      check(!(await second.innerText()).includes("waits for the reply above"), "wait text stays");
      check((await count(page, "[data-waiting]")) === 0, "waiting marker stays");
      return;
    }
    case "23.3": {
      seedCheckout();
      play([init, ...tool("t1", "Read", { file_path: "src/a.ts" }, "file text"), ...tool("t2", "Glob", { pattern: "*.ts" }, "a.ts"), ...tool("t3", "Bash", { command: "werk show retry" }), wait(8000), ...text("m9", "all done"), result()]);
      await page.goto(`${url}/map/checkout-retry`);
      await send(page, "look around");
      const run = page.locator("[data-run]");
      await until(async () => (await run.count()) === 1, "one run line");
      await expectEq(async () => await run.locator("[data-run-line]").innerText().catch(() => ""), /Bash.*werk show retry/, "latest tool and first line of input");
      check((await run.innerText()).includes("3"), "no count of 3");
      check((await run.getAttribute("open")) === null, "the line is open");
      const t1 = await run.locator("[data-timer]").innerText();
      await until(async () => (await run.locator("[data-timer]").innerText()) !== t1, "timer counts up", 6000);
      console.log("TIMER", t1, "->", await run.locator("[data-timer]").innerText());
      await run.locator("summary").click();
      check((await run.locator("[data-call]").count()) === 3, "three calls do not show");
      const open = await run.innerText();
      check(open.includes("src/a.ts") && open.includes("file text") && open.includes("*.ts") && open.includes("werk show retry"), `calls lack input or output: ${open}`);
      const stop = page.getByRole("button", { name: "Stop the turn" });
      check((await stop.getAttribute("data-icon")) === "dot", "not a dot before hover");
      await stop.hover();
      check((await stop.getAttribute("data-icon")) === "stop", "dot does not turn into a stop icon");
      await stop.click();
      await expectEq(async () => await page.locator("[data-turn-text]").first().innerText(), /interrupted|idle/, "turn stops, header shows no turn runs");
      await until(async () => (await stop.count()) === 0, "no stop control after the stop");
      await expectEq(async () => (await page.locator("[data-turn-state]").getAttribute("data-turn-state")) ?? "", "idle", "state idle");
      await page.locator("[data-turn-state] [data-pulse]").hover();
      check((await page.locator("[data-turn-state] svg rect").count()) === 0, "stop icon shows over the still dot");
      return;
    }
    case "23.4": {
      seedCheckout();
      play([init, ...text("m1", "unused"), result()]);
      await page.goto(`${url}/map/checkout-retry`);
      await page.locator('[data-state="empty"]').waitFor({ timeout: T });
      core?.kill("SIGTERM");
      await new Promise((r) => core?.once("exit", r));
      await send(page, "Retry the build");
      await until(async () => (await count(page, "[data-toast]")) === 1, "toast shows");
      console.log("TOAST:", await page.locator("[data-toast]").innerText());
      check((await count(page, "[data-turn]")) === 0, "message shows in the log");
      check((await composer(page).inputValue()) === "Retry the build", "composer lacks the text");
      check((await page.locator("[data-toast]").innerText()).trim().length > 0, "toast has no reason");
      await until(async () => (await count(page, "[data-toast]")) === 0, "toast fades", 12000);
      return;
    }
    case "23.5": {
      seedCheckout();
      play([init, ...text("m1", "An explanation."), result()]);
      await page.goto(`${url}/map/checkout-retry`);
      await page.locator('[data-state="empty"]').waitFor({ timeout: T });
      await page.getByRole("button", { name: "Explain this card" }).click();
      check((await composer(page).inputValue()) === "Explain this card", "composer lacks the starter");
      check((await count(page, "[data-turn]")) === 0, "a message was sent");
      await composer(page).press("Enter");
      await until(async () => (await count(page, "[data-turn]")) === 1, "message shows in the log");
      check((await page.locator("[data-turn]").first().innerText()).includes("Explain this card"), "wrong message");
      check((await page.getByRole("button", { name: "Explain this card" }).count()) === 0, "starters remain");
      return;
    }
    case "30.1": {
      seedCheckout();
      await ctx.grantPermissions(["clipboard-read", "clipboard-write"]);
      play(
        [init, ...text("a1", "half a reply"), wait(300), { stderr: "Invalid API key" }, { stderr: "    at Object.run (agent.js:10:5)" }, { stderr: "    at main (agent.js:99:1)" }, { crash: 3 }],
        [init, ...text("b1", "back again"), result()],
      );
      await page.goto(`${url}/map/checkout-retry`);
      await send(page, "hello");
      const line = page.locator("[data-dead-line]");
      await until(async () => (await line.count()) === 1, "red line");
      const lt = await line.innerText();
      console.log("RED LINE:", JSON.stringify(lt));
      check(lt.includes("The agent stopped: Invalid API key"), "red line text wrong");
      check(!lt.includes("agent.js"), "red line holds the stack trace");
      check((await count(page, '[data-slot="chat-header"] [data-dead]')) === 1, "no dead mark");
      check((await composer(page).getAttribute("placeholder")) === "Your next message starts a new agent", "placeholder wrong");
      await line.getByRole("button", { name: "Copy error" }).click();
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      console.log("CLIPBOARD:", JSON.stringify(copied));
      check(copied.includes("Invalid API key") && copied.includes("at Object.run (agent.js:10:5)") && copied.includes("at main (agent.js:99:1)"), "clipboard lacks the whole error");
      await send(page, "again");
      await until(async () => (await count(page, "[data-dead-line]")) === 0, "red line goes");
      check((await count(page, "[data-dead]")) === 0, "dead mark stays");
      check((await composer(page).getAttribute("placeholder")) !== "Your next message starts a new agent", "restart placeholder stays");
      await until(() => messages().length === 2, "a new agent got the message");
      const launches = records().filter((r) => r.kind === "launch").length;
      check(launches === 2, `expected a second agent launch, saw ${launches}`);
      return;
    }
    case "30.2": {
      seedCheckout();
      const input = { command: "werk add retry" };
      play([init, { ask: { id: "q1", tool: "Bash", input, reason: "Not on the allow list", suggestions: [{ type: "addRules", rules: [{ toolName: "Bash", ruleContent: "werk add:*" }], behavior: "allow", destination: "localSettings" }] } }, { await: "q1" }, { run: "echo ran" }, wait(2500), ...text("m1", "done"), result()]);
      await page.goto(`${url}/map/checkout-retry`);
      await send(page, "run it");
      const bar = page.locator('[data-ask="q1"]');
      await until(async () => (await bar.count()) === 1, "question bar");
      const bt = await bar.innerText();
      console.log("BAR:", JSON.stringify(bt));
      check(bt.includes("Bash"), "no tool");
      check((await bar.locator("[data-ask-call]").innerText()).includes("werk add retry"), "no whole call in code block");
      check((await bar.locator("[data-ask-call]").evaluate((e) => e.tagName)) === "PRE", "call is not a code block");
      check(bt.includes("Not on the allow list"), "no reason");
      check((await bar.getByRole("button", { name: "Allow once" }).count()) === 1, "no Allow once");
      check((await bar.getByRole("button", { name: /^Always allow .*werk add/ }).count()) === 1, "no Always allow with the rule");
      check((await bar.getByRole("button", { name: "Deny" }).count()) === 1, "no Deny");
      const border = await bar.evaluate((e) => { const s = getComputedStyle(e); return { w: s.borderLeftWidth, c: s.borderLeftColor }; });
      console.log("BORDER:", JSON.stringify(border));
      check(parseFloat(border.w) > 0, "no left border");
      check((await page.locator("[data-turn-state]").getAttribute("data-turn-state")) === "waiting", "state not waiting");
      check((await headerText()).includes("waits for you"), "header does not read waits for you");
      check((await count(page, ".animate-pulse[data-pulse]")) === 0, "dot pulses");
      const dotColor = await page.locator("[data-turn-state] [data-pulse] , [data-turn-state] [data-pulse=still]").first().evaluate((e) => getComputedStyle(e).backgroundColor);
      console.log("DOT COLOR:", dotColor, "BORDER COLOR:", border.c);
      check(dotColor === border.c, "the dot is not the colour of the amber border");
      const page2 = await ctx.newPage();
      await page2.goto(`${url}/map/checkout-retry`);
      await page2.locator('[data-ask="q1"]').waitFor({ timeout: T });
      await bar.getByRole("button", { name: "Allow once" }).dblclick();
      await until(async () => (await count(page, "[data-ask]")) === 0 && (await count(page2, "[data-ask]")) === 0, "bar goes from both pages");
      await until(async () => (await count(page, ".animate-pulse[data-pulse]")) === 1, "dot pulses again");
      check(!(await headerText()).includes("waits for you"), "state still reads waits for you");
      await until(async () => (await count(page, "[data-turn-end]")) === 1, "turn finishes");
      const answers = records().filter((r) => r.kind === "answer");
      console.log("ANSWERS:", JSON.stringify(answers));
      check(answers.length === 1 && answers[0]?.allow === true, "the agent did not get exactly one allow");
      const ran = records().filter((r) => r.kind === "run");
      check(ran.length === 1, "the call did not run");
      return;
    }
    case "30.3": {
      seedCheckout();
      play([init, { ask: { id: "q1", tool: "Bash", input: { command: "first" } } }, { ask: { id: "q2", tool: "Bash", input: { command: "second" } } }, { await: "q1" }, { await: "q2" }, wait(1500), ...text("m1", "done"), result()]);
      await page.goto(`${url}/map/checkout-retry`);
      await send(page, "run both");
      await until(async () => (await count(page, "[data-ask]")) === 2, "two bars");
      await page.locator("body").click({ position: { x: 5, y: 5 } }).catch(() => {});
      await page.keyboard.press("Escape");
      await until(async () => (await count(page, '[data-ask="q1"]')) === 0, "first bar goes");
      check((await count(page, '[data-ask="q2"]')) === 1, "second bar went too");
      const before = messages().length;
      await composer(page).focus();
      await composer(page).fill("some typed text");
      await composer(page).press("Meta+Enter");
      await until(async () => (await count(page, "[data-ask]")) === 0, "second bar goes");
      check((await composer(page).inputValue()) === "some typed text", "typed text did not stay");
      await Bun.sleep(300);
      check(messages().length === before, "a message was sent from the composer");
      const answers = records().filter((r) => r.kind === "answer");
      console.log("ANSWERS:", JSON.stringify(answers));
      check(answers.some((a) => a.ask === "q1" && a.allow === false), "first not denied");
      check(answers.some((a) => a.ask === "q2" && a.allow === true), "second not allowed");
      check(!(await headerText()).includes("waits for you"), "state still waits for you");
      return;
    }
    case "30.4": {
      seedCheckout();
      const questions = [{ question: "Which store?", header: "Store", multiSelect: false, options: [{ label: "File", description: "One file" }, { label: "Db", description: "A database" }] }];
      play([init, { ask: { id: "q1", tool: "AskUserQuestion", input: { questions } } }, { await: "q1" }, ...text("m1", "thanks"), result()]);
      await page.goto(`${url}/map/checkout-retry`);
      await send(page, "ask me");
      const form = page.locator('[data-ask="q1"]');
      await until(async () => (await form.count()) === 1, "form");
      const opts = form.locator("[data-option]");
      check((await opts.count()) === 2, "not two options");
      const o0 = await opts.nth(0).innerText();
      const o1 = await opts.nth(1).innerText();
      check(o0.includes("A") && o0.includes("File") && o0.includes("One file") && o1.includes("B") && o1.includes("Db") && o1.includes("A database"), `options: ${o0} | ${o1}`);
      check((await form.locator('input[type="radio"]').count()) === 2, "not single choice");
      await opts.nth(1).click();
      await form.getByPlaceholder("Something else").fill("also keep the old name");
      werk("add", "redraw-card", "--title", "Redraw card", "--why", "Changes the map.", "--parent", "checkout-retry", "--status", "open", "--who", "me");
      werk("accept", "redraw-card", "--actor", "you");
      await until(async () => (await page.getByText("Redraw card").count()) > 0, "page redraws for the map change");
      check((await form.locator('input[type="radio"]').nth(1).isChecked()) === true, "pick lost on redraw");
      check((await form.getByPlaceholder("Something else").inputValue()) === "also keep the old name", "text lost on redraw");
      await form.getByRole("button", { name: "Submit answer" }).click();
      await until(async () => (await count(page, "[data-ask]")) === 0, "form goes");
      await until(async () => (await count(page, "[data-turn-end]")) === 1, "turn finishes");
      const recs = records();
      console.log("RECORDS:", JSON.stringify(recs.filter((r) => r.kind !== "launch")));
      const sent = recs.filter((r) => r.kind === "answer" || r.kind === "message").map((r) => r.text ?? "").join("\n");
      check(sent.includes('For "Which store?": Db, also keep the old name'), `the agent did not receive the one answer line: ${sent}`);
      check((await count(page, "[data-toast]")) === 0 && (await count(page, "[data-dead-line]")) === 0, "an error shows");
      check((await ends(page).getAttribute("data-ok")) === "true", "turn did not end ok");
      return;
    }
    case "30.5": {
      seedCheckout();
      const long = Array.from({ length: 60 }, (_, i) => `Paragraph ${i + 1}.`).join("\n\n");
      const tasks = (ids: string[]) => ({ event: { type: "system", subtype: "background_tasks", tasks: ids.map((i) => ({ id: i })) } });
      play([init, ...text("m1", long), tasks(["a", "b"]), result(), wait(3000), tasks(["a"]), wait(3000), tasks([])]);
      await page.goto(`${url}/map/checkout-retry`);
      await send(page, "start work");
      const pinned = page.locator("[data-background-line]");
      await until(async () => (await pinned.count()) === 1, "pinned line");
      const t = await pinned.innerText();
      console.log("LINE 2 TASKS:", JSON.stringify(t));
      check(/background work runs/i.test(t) && t.includes("2"), "line wrong for two tasks");
      await until(async () => (await count(page, "[data-turn-end]")) === 1, "turn ended");
      check((await page.locator("[data-turn-state]").getAttribute("data-turn-state")) === "running", "conversation does not read as running");
      check((await page.locator("[data-turn]").count()) === 1, "turn count");
      // scroll the log: the pinned line stays in view
      await page.evaluate(() => { for (const e of Array.from(document.querySelectorAll("*"))) if (e.scrollHeight > e.clientHeight + 20 && getComputedStyle(e).overflowY !== "visible") (e as HTMLElement).scrollTop = 0; });
      const box = await pinned.boundingBox();
      const vh = page.viewportSize()?.height ?? 800;
      check(box && box.y >= 0 && box.y + box.height <= vh, `pinned line is out of view: ${JSON.stringify(box)}`);
      await expectEq(async () => (await pinned.count()) ? await pinned.innerText() : "", /1 task$/, "line for one task");
      await until(async () => (await pinned.count()) === 0, "line goes at zero tasks");
      check((await page.locator("[data-turn-state]").getAttribute("data-turn-state")) === "idle", "conversation does not read as idle");
      return;
    }
    default:
      throw new Error(`no scenario ${id}`);
  }
}

let ok = false;
try {
  const url = await startCore();
  browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  if (id === "23.4") {
    // the server is started by startCore above; the scenario stops it itself
  }
  await scenario(url, ctx, page);
  ok = true;
  console.log("PASS", id);
} catch (e) {
  console.log(String((e as Error).message ?? e));
} finally {
  await browser?.close().catch(() => {});
  core?.kill("SIGTERM");
  rmSync(scratch, { recursive: true, force: true });
}
process.exit(ok ? 0 : 1);
