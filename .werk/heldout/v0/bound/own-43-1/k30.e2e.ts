// Held-out steps of v0/30: the chat pane shows a dead agent, open questions and background tasks.
// Each test starts this checkout's server on a copy of the base project, with the fake agent first on the search list.
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { expect, type Page, test } from "@playwright/test";

const ROOT = process.env.WERK_ROOT as string;
const BASE = process.env.WERK_BASE as string;
const CLI = join(ROOT, "core", "program", "src", "cli.ts");
const FAKE_BIN = join(ROOT, "testing", "fake-agent", "bin");

type Step = Record<string, unknown>;
const line = (event: Record<string, unknown>): Step => ({ event });
const stream = (event: Record<string, unknown>): Step => line({ type: "stream_event", event });
const init = line({ type: "system", subtype: "init", session_id: "k30-session" });
const result = line({ type: "result", subtype: "success", is_error: false, total_cost_usd: 0.1, duration_ms: 1000 });
const wait = (ms: number): Step => ({ wait: ms });
const text = (id: string, words: string): Step[] => [
  stream({ type: "message_start", message: { id } }),
  stream({ type: "content_block_start", index: 0, content_block: { type: "text" } }),
  stream({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: words } }),
  line({ type: "assistant", message: { id, content: [{ type: "text", text: words }] } }),
];
const tasks = (ids: string[]): Step => line({ type: "system", subtype: "background_tasks", tasks: ids.map((id) => ({ id })) });

interface Werk {
  url: string;
  dir: string;
  script: string;
  play: (...replies: Step[][]) => void;
  records: () => Record<string, any>[];
  cli: (...args: string[]) => { code: number | null; out: string };
}

let proc: ChildProcess | undefined;
let scratch = "";

async function startWerk(): Promise<Werk> {
  scratch = realpathSync(mkdtempSync(join(tmpdir(), "werk-k30-")));
  const dir = join(scratch, "project");
  cpSync(BASE, dir, { recursive: true });
  const home = join(scratch, "home");
  const script = join(scratch, "script.json");
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined) continue;
    if (/^(WERK_|CLAUDE|ANTHROPIC_|GIT_)/.test(k) && !["WERK_PORT_FIRST", "WERK_PORT_LAST"].includes(k)) continue;
    env[k] = v;
  }
  env.HOME = home;
  env.PATH = [FAKE_BIN, ...(process.env.PATH ?? "").split(delimiter)].join(delimiter);
  env.CI = "true";
  env.WERK_FAKE_SCRIPT = script;
  env.BUN_OPTIONS = `--tsconfig-override=${join(ROOT, ".werk-heldout", "m25_tsconfig.json")}`;
  spawnSync("mkdir", ["-p", home]);
  proc = spawn("bun", [join(ROOT, ".werk-heldout", "k30_core.ts"), dir, process.env.WERK_DIST as string], { cwd: dir, env, stdio: ["ignore", "pipe", "pipe"] });
  let seen = "";
  const url = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`werk did not start:\n${seen}`)), 60000);
    const onData = (chunk: Buffer) => {
      seen += chunk.toString();
      const found = /werk serving .+ at (http:\/\/\S+)/.exec(seen)?.[1];
      if (found) {
        clearTimeout(timer);
        resolve(found);
      }
    };
    proc?.stdout?.on("data", onData);
    proc?.stderr?.on("data", onData);
    proc?.on("exit", (code) => reject(new Error(`werk exited with ${code}:\n${seen}`)));
  });
  proc.removeAllListeners("exit");
  return {
    url,
    dir,
    script,
    play: (...replies) => writeFileSync(script, JSON.stringify({ roles: { chat: { replies } } })),
    records: () =>
      existsSync(`${script}.launches.jsonl`)
        ? readFileSync(`${script}.launches.jsonl`, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l))
        : [],
    cli: (...args) => {
      const r = spawnSync("bun", [CLI, ...args], { cwd: dir, env, encoding: "utf8" });
      return { code: r.status, out: `${r.stdout}${r.stderr}` };
    },
  };
}

test.afterEach(async () => {
  if (proc) {
    proc.kill("SIGTERM");
    await new Promise((r) => setTimeout(r, 500));
    proc.kill("SIGKILL");
    proc = undefined;
  }
  if (scratch) rmSync(scratch, { recursive: true, force: true });
  scratch = "";
});

const composer = (page: Page) => page.getByRole("textbox", { name: "Message" });
async function send(page: Page, message: string) {
  await composer(page).fill(message);
  await composer(page).press("Enter");
}
/** The rgb of any computed css colour (the page may give oklch), read back from a canvas pixel. */
async function rgb(page: Page, css: string): Promise<[number, number, number]> {
  return page.evaluate((c) => {
    const ctx = document.createElement("canvas").getContext("2d") as CanvasRenderingContext2D;
    ctx.fillStyle = c;
    ctx.fillRect(0, 0, 1, 1);
    const d = ctx.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2]] as [number, number, number];
  }, css);
}

test("30.1 a late crash shows the red line and Copy error copies the whole error", async ({ page }) => {
  const werk = await startWerk();
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const stack = ["    at run (/app/agent.js:10:5)", "    at main (/app/agent.js:42:1)", "    at process.processTicksAndRejections (node:internal/process/task_queues:95:5)"];
  werk.play(
    [init, ...text("a1", "half a reply"), wait(300), { stderr: "Invalid API key" }, ...stack.map((s) => ({ stderr: s })), { crash: 3 }],
    [init, ...text("b1", "back again"), result],
  );
  await page.goto(`${werk.url}/map/what`);
  await send(page, "hello");

  const dead = page.locator("[data-dead-line]");
  await expect(dead).toContainText("Invalid API key");
  // The step names this exact line; the check is soft so the rest of the step still runs.
  expect.soft((await dead.locator("span").nth(1).innerText()).trim()).toBe("The agent stopped: Invalid API key");
  await expect(page.locator('[data-slot="chat-header"] [data-dead]')).toBeVisible();
  await expect(page.locator('[data-slot="chat-header"] [data-turn-text]')).toBeVisible();
  await expect(dead.getByRole("button", { name: "Copy error" })).toBeVisible();
  const color = await dead.evaluate((e) => getComputedStyle(e).color);
  const [r, g, b] = await rgb(page, color);
  expect(r > g + 40 && r > b + 40, `the line is not red: ${color}`).toBe(true);
  const pane = await page.locator("[data-chat]").innerText();
  // Soft, so the rest of the step still runs: the whole error must show only in the clipboard, not in the pane.
  expect.soft(pane, "the pane shows a later line of the error").not.toContain("agent.js");
  expect.soft(pane, "the pane shows a later line of the error").not.toContain("processTicksAndRejections");
  await expect(composer(page)).toHaveAttribute("placeholder", "Your next message starts a new agent");

  await dead.getByRole("button", { name: "Copy error" }).click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain("Invalid API key");
  for (const s of stack) expect(copied).toContain(s.trim());

  await composer(page).fill("again");
  await composer(page).press("Enter");
  await expect.poll(() => werk.records().filter((x) => x.kind === "launch").length).toBe(2);
  await expect(page.locator("[data-dead-line]")).toHaveCount(0);
  await expect(page.locator("[data-dead]")).toHaveCount(0);
  await expect(composer(page)).not.toHaveAttribute("placeholder", "Your next message starts a new agent");
});

test("30.2 an approval waits in an amber bar, and Allow once resumes the turn", async ({ page, browser }) => {
  const werk = await startWerk();
  const call = { command: "werk add retry" };
  werk.play([
    init,
    {
      ask: {
        id: "q1",
        tool: "Bash",
        input: call,
        reason: "Not on the allow list, ask first",
        suggestions: [{ type: "addRules", rules: [{ toolName: "Bash", ruleContent: "werk add:*" }], behavior: "allow", destination: "localSettings" }],
      },
    },
    { await: "q1" },
    wait(2500),
    ...text("m1", "done"),
    result,
  ]);
  await page.goto(`${werk.url}/map/what`);
  await send(page, "run it");

  const bar = page.locator('[data-ask="q1"]');
  await expect(bar).toBeVisible();
  const header = page.locator('[data-slot="chat-header"]');
  // The bar sits above the header row.
  const barBox = (await bar.boundingBox()) as { y: number; height: number };
  const headBox = (await header.boundingBox()) as { y: number };
  expect(barBox.y + barBox.height).toBeLessThanOrEqual(headBox.y + 1);
  const border = await bar.evaluate((e) => getComputedStyle(e).borderLeftColor);
  const [br, bg, bb] = await rgb(page, border);
  expect(br > 180 && bg > 90 && bb < 90 && br > bg, `the left border is not amber: ${border}`).toBe(true);
  await expect(bar.locator("[data-ask-tool]")).toHaveText("Bash");
  const code = await bar.locator("[data-ask-call]").evaluate((e) => ({ tag: e.tagName, text: e.textContent }));
  expect(code.tag).toBe("PRE");
  expect(JSON.parse(code.text ?? "")).toEqual(call);
  await expect(bar.locator("[data-ask-reason]")).toHaveText("Not on the allow list, ask first");
  await expect(bar.getByRole("button", { name: "Allow once" })).toBeVisible();
  const always = bar.getByRole("button", { name: /^Always allow/ });
  await expect(always).toContainText("werk add");
  await expect(bar.getByRole("button", { name: "Deny" })).toBeVisible();
  await expect(page.locator("[data-turn-text]")).toContainText("waits for you");
  await expect(page.locator("[data-turn-state]")).toHaveAttribute("data-turn-state", "waiting");
  await expect(page.locator(".animate-pulse")).toHaveCount(0);
  const dot = await header.locator("[data-pulse]").first().locator("span, :scope").first().evaluate((e) => getComputedStyle(e).backgroundColor);
  const [dr, dg, db] = await rgb(page, dot);
  expect(dr > 180 && db < 90, `the dot is not amber: ${dot}`).toBe(true);

  // A second page on the same project shows the same question.
  const second = await browser.newPage();
  await second.goto(`${werk.url}/map/what`);
  await expect(second.locator('[data-ask="q1"]')).toBeVisible();

  let posts = 0;
  page.on("request", (req) => {
    if (req.method() === "POST" && /answer/.test(`${req.url()}${req.postData() ?? ""}`)) posts++;
  });
  await bar.getByRole("button", { name: "Allow once" }).dblclick();
  await expect(page.locator("[data-ask]")).toHaveCount(0);
  await expect(second.locator("[data-ask]")).toHaveCount(0);
  expect(posts).toBe(1);
  expect(werk.records().filter((x) => x.kind === "answer" && x.ask === "q1")).toHaveLength(1);
  await expect(page.locator("[data-turn-text]")).not.toContainText("waits for you");
  await expect(page.locator("[data-turn-state]")).toHaveAttribute("data-turn-state", "running");
  await expect(page.locator(".animate-pulse")).toHaveCount(1);
  await expect(page.locator("[data-turn-end]")).toBeVisible();
  expect(werk.records().find((x) => x.kind === "answer" && x.ask === "q1")?.allow).toBe(true);
  await second.close();
});

test("30.3 keys answer the first of several stacked questions", async ({ page }) => {
  const werk = await startWerk();
  werk.play([
    init,
    { ask: { id: "q1", tool: "Bash", input: { command: "rm one" } } },
    { ask: { id: "q2", tool: "Bash", input: { command: "rm two" } } },
    { await: "q1" },
    { await: "q2" },
    wait(2500),
    ...text("m1", "finished"),
    result,
  ]);
  await page.goto(`${werk.url}/map/what`);
  await send(page, "go");
  await expect(page.locator('[data-ask="q1"]')).toBeVisible();
  await expect(page.locator('[data-ask="q2"]')).toBeVisible();
  const header = page.locator('[data-slot="chat-header"]');
  const bars = [await page.locator('[data-ask="q1"]').boundingBox(), await page.locator('[data-ask="q2"]').boundingBox(), await header.boundingBox()] as { y: number }[];
  expect(bars[0].y).toBeLessThan(bars[1].y);
  expect(bars[1].y).toBeLessThan(bars[2].y);

  await page.keyboard.press("Escape");
  await expect(page.locator('[data-ask="q1"]')).toHaveCount(0);
  await expect(page.locator('[data-ask="q2"]')).toBeVisible();
  await expect.poll(() => werk.records().find((x) => x.kind === "answer" && x.ask === "q1")?.allow).toBe(false);

  await composer(page).click();
  await composer(page).fill("typed text");
  await composer(page).press("Meta+Enter");
  await expect(page.locator('[data-ask="q2"]')).toHaveCount(0);
  await expect.poll(() => werk.records().find((x) => x.kind === "answer" && x.ask === "q2")?.allow).toBe(true);
  await expect(composer(page)).toHaveValue("typed text");
  expect(werk.records().filter((x) => x.kind === "message")).toHaveLength(1);
  await expect(page.locator("[data-turn-text]")).not.toContainText("waits for you");
});

test("30.4 a question form is answered with one pick and free text", async ({ page }) => {
  const werk = await startWerk();
  const questions = [
    {
      question: "Which name stays?",
      header: "Name",
      multiSelect: false,
      options: [
        { label: "Old name", description: "Keep what exists" },
        { label: "New name", description: "Use the new word" },
      ],
    },
  ];
  werk.play([init, { ask: { id: "q1", tool: "AskUserQuestion", input: { questions } } }, { await: "q1" }, wait(1500), ...text("m1", "thanks"), result]);
  await page.goto(`${werk.url}/map/what`);
  await send(page, "ask me");

  const form = page.locator('[data-ask="q1"]');
  const options = form.locator("[data-option]");
  await expect(options).toHaveCount(2);
  await expect(options.nth(0)).toContainText("A");
  await expect(options.nth(0)).toContainText("Old name");
  await expect(options.nth(0)).toContainText("Keep what exists");
  await expect(options.nth(1)).toContainText("B");
  await expect(options.nth(1)).toContainText("Use the new word");
  await expect(form.locator('input[type="radio"]')).toHaveCount(2);
  await options.nth(1).click();
  const free = form.getByPlaceholder("Something else");
  await free.fill("also keep the old name");

  // The map changes, and the page redraws.
  const added = werk.cli("add", "redraw-card", "--title", "A card that redraws the page", "--why", "It changes the map.", "--parent", "what");
  expect(added.code, added.out).toBe(0);
  await expect(page.getByText("A card that redraws the page").first()).toBeVisible();
  await expect(form.locator('input[type="radio"]').nth(1)).toBeChecked();
  await expect(free).toHaveValue("also keep the old name");

  await form.getByRole("button", { name: "Submit answer" }).click();
  await expect(page.locator("[data-ask]")).toHaveCount(0);
  const answer = await expect.poll(() => werk.records().find((x) => x.kind === "answer" && x.ask === "q1")).toBeTruthy();
  void answer;
  const rec = werk.records().find((x) => x.kind === "answer" && x.ask === "q1") as Record<string, any>;
  expect(rec.text).toBe('For "Which name stays?": New name, also keep the old name');
  await expect(page.locator("[data-toast]")).toHaveCount(0);
  await expect(page.locator("[data-dead-line]")).toHaveCount(0);
  await expect(page.locator("[data-turn-end]")).toBeVisible();
  await expect(page.locator("[data-turn-end]")).toHaveAttribute("data-ok", "true");
});

test("30.5 a pinned line shows while background tasks run", async ({ page }) => {
  const werk = await startWerk();
  const long = Array.from({ length: 60 }, (_, i) => `Paragraph ${i + 1} of a long reply.`).join("\n\n");
  werk.play([init, ...text("m1", long), result, wait(3500), tasks(["a", "b"]), wait(3500), tasks(["a"]), wait(3500), tasks([])]);
  await page.goto(`${werk.url}/map/what`);
  await send(page, "start work");
  await expect(page.locator("[data-turn-end]")).toBeVisible();
  await expect(page.locator("[data-background-line]")).toHaveCount(0);

  const pinned = page.locator('[data-slot="status-lines"] [data-background-line]');
  await expect(pinned).toContainText("Background work runs", { timeout: 10000 });
  const stateOf = () => page.locator("[data-turn-state]").getAttribute("data-turn-state");
  expect(await stateOf()).toBe("running");
  await expect(page.getByRole("button", { name: "Stop the turn" })).toHaveCount(0);
  await expect(page.locator("[data-turn-text]")).toContainText("background work runs");
  // The line stays in view while the log scrolls.
  const logEl = page.locator('[data-slot="chat-log"]');
  expect(await logEl.evaluate((e) => e.scrollHeight > e.clientHeight)).toBe(true);
  const before = await pinned.boundingBox();
  await logEl.evaluate((e) => {
    e.scrollTop = 0;
  });
  await expect(pinned).toBeInViewport();
  expect(await pinned.boundingBox()).toEqual(before);
  await logEl.evaluate((e) => {
    e.scrollTop = e.scrollHeight / 2;
  });
  await expect(pinned).toBeInViewport();
  expect(await logEl.evaluate((e) => e.contains(document.querySelector("[data-background-line]")))).toBe(false);

  await expect(pinned).toContainText("1 task", { timeout: 10000 });
  await expect(pinned).toBeVisible();
  expect(await stateOf()).toBe("running");

  await expect(pinned).toHaveCount(0, { timeout: 10000 });
  await expect(page.locator("[data-turn-state]")).toHaveAttribute("data-turn-state", "idle");
});
