// Held-out steps of v0/23: a real core on a copy of the base project, the checkout's fake agent as the chat, and Chromium.
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, expect, type Page } from "@playwright/test";

const root = process.env.WERK_ROOT as string;
const work = process.env.WERK_WORK as string;
const step = process.argv[2] as string;
const here = `${root}/.werk-heldout`;
const scratch = mkdtempSync(join(tmpdir(), "u23-"));
const home = mkdtempSync(join(tmpdir(), "u23-home-"));
const scriptPath = join(scratch, "script.json");
const dist = join(scratch, "dist");

// The cleaned environment of a test run: no setting of werk, the agent or git, an empty home, the fake agent first on the path.
const env: Record<string, string> = {};
for (const [k, v] of Object.entries(process.env)) {
  if (v === undefined) continue;
  if (["WERK_PORT_FIRST", "WERK_PORT_LAST", "PLAYWRIGHT_BROWSERS_PATH"].includes(k) || !/^(WERK_|CLAUDE|ANTHROPIC_|GIT_)/.test(k)) env[k] = v;
}
env.HOME = home;
env.CI = "true";
env.PATH = [`${root}/testing/fake-agent/bin`, ...(process.env.PATH ?? "").split(":").filter((p) => p && !/\/(node_modules\/\.bin|bin)$/.test(p) || /\.bun\/bin|\/usr\/|\/bin$/.test(p))].join(":");
env.BUN_OPTIONS = `--tsconfig-override=${here}/u23_tsconfig.json`;
env.WERK_FAKE_SCRIPT = scriptPath;
env.WERK_U23_DIST = dist;

type Step = Record<string, unknown>;
const line = (event: Record<string, unknown>): Step => ({ event });
const stream = (event: Record<string, unknown>): Step => line({ type: "stream_event", event });
const init = line({ type: "system", subtype: "init", session_id: "u23-session" });
const wait = (ms: number): Step => ({ wait: ms });
const result = (cost = 0.25, ms = 2000): Step => line({ type: "result", subtype: "success", is_error: false, total_cost_usd: cost, duration_ms: ms });
function text(id: string, words: string, pause = 0): Step[] {
  const half = Math.ceil(words.length / 2);
  return [
    stream({ type: "message_start", message: { id } }),
    stream({ type: "content_block_start", index: 0, content_block: { type: "text" } }),
    stream({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: words.slice(0, half) } }),
    stream({ type: "message_delta", usage: { output_tokens: 7 } }),
    ...(pause > 0 ? [wait(pause)] : []),
    stream({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: words.slice(half) } }),
    line({ type: "assistant", message: { id, content: [{ type: "text", text: words }] } }),
  ];
}
function tool(id: string, name: string, input: Record<string, unknown>, output?: string): Step[] {
  return [
    line({ type: "assistant", message: { id: `m-${id}`, content: [{ type: "tool_use", id, name, input }] } }),
    ...(output === undefined ? [] : [line({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content: output }] } })]),
  ];
}
const play = (...replies: Step[][]) => writeFileSync(scriptPath, JSON.stringify({ roles: { chat: { replies } } }));

/** The card of the steps, written into the map log as the log's own events: a real card under "what". */
function addCard(id: string, title: string, why: string) {
  const at = "2026-01-01T00:00:00Z";
  const added = { type: "map:node-added", at, actor: "person", id, kind: "card", title, why, body: "", status: "open", who: null, parent: "what", whyNot: "", url: "", finding: "", noBasis: "", unchallenged: "", obligation: "" };
  const accepted = { type: "map:accepted", at, actor: "person", id };
  appendFileSync(join(work, ".werk", "log.jsonl"), `${JSON.stringify(added)}\n${JSON.stringify(accepted)}\n`);
}

let server: ReturnType<typeof spawn> | undefined;
let serverExit: Promise<void> | undefined;
async function startServer(): Promise<string> {
  const build = spawnSync(process.execPath, [`${root}/node_modules/.bin/vite`, "build", "--config", `${here}/u23_vite.config.ts`], { cwd: root, env, encoding: "utf8" });
  if (build.status !== 0) throw new Error(`FAIL: client build: ${build.stdout}${build.stderr}`);
  server = spawn(process.execPath, [`${here}/u23_serve.ts`], { cwd: work, env, stdio: ["ignore", "pipe", "pipe"] });
  serverExit = new Promise((r) => server?.once("exit", () => r()));
  let seen = "";
  return await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`FAIL: the server did not start: ${seen}`)), 30000);
    const on = (c: Buffer) => {
      seen += c.toString();
      const url = /werk serving at (http:\/\/\S+)/.exec(seen)?.[1];
      if (url) {
        clearTimeout(timer);
        resolve(url);
      }
    };
    server?.stdout?.on("data", on);
    server?.stderr?.on("data", on);
    server?.once("exit", () => reject(new Error(`FAIL: the server exited: ${seen}`)));
  });
}
async function stopServer() {
  if (!server) return;
  server.kill("SIGTERM");
  await Promise.race([serverExit, Bun.sleep(5000)]);
  server.kill("SIGKILL");
}

const composer = (page: Page) => page.getByRole("textbox", { name: "Message" });
const headerText = (page: Page) => page.locator("[data-turn-text]");
async function send(page: Page, message: string) {
  await composer(page).fill(message);
  await composer(page).press("Enter");
}
const T = { timeout: 10000 };

async function main() {
  addCard("checkout-retries", "Checkout retries", "A failed payment is tried again.");
  const base = await startServer();
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  try {
    await page.goto(`${base}/map/checkout-retries`);
    await expect(page.locator("[data-chat]")).toBeVisible(T);
    await expect(page.locator('[data-state="empty"]')).toBeVisible(T);

    if (step === "23.1") {
      play([init, ...text("m1", "**Three** tries, as asked.", 2500), result(0.25, 2000)]);
      await expect(page.getByRole("button", { name: "Explain this card" })).toBeVisible();
      await send(page, "Make it three tries");
      const turn = page.locator("[data-turn]").first();
      await expect(turn.locator('[data-role="message"]')).toHaveText("Make it three tries", T);
      await expect(headerText(page)).toHaveText(/^(thinking|running a tool|writing) · \d+s · \d+(\.\d)?k? tokens$/, T);
      const dot = page.getByRole("button", { name: "Stop the turn" }).locator("[data-pulse]");
      await expect(dot).toHaveClass(/animate-pulse/);
      await expect(turn.locator('[data-part="streaming"]')).toContainText("Three", T);
      await expect(turn.locator('[data-part="streaming"] strong')).toHaveText("Three");
      await expect(turn.locator('[data-part="text"]')).toHaveText("Three tries, as asked.", T);
      await expect(turn.locator('[data-part="text"] strong')).toHaveText("Three");
      await expect(turn.locator("[data-turn-end]")).toBeVisible(T);
      await expect(headerText(page)).toHaveText(/^2s · \$0\.25$/);
      await expect(page.locator('[data-state="empty"]')).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Explain this card" })).toHaveCount(0);
    } else if (step === "23.2") {
      play(
        [init, ...text("a1", "part one"), wait(2000), ...text("a2", "part two"), result()],
        [...text("b1", "for the second"), result()],
      );
      await send(page, "Summarise the open cards");
      const first = page.locator("[data-turn]").first();
      await expect(first).toContainText("part one", T);
      await expect(headerText(page)).not.toHaveText("idle");
      await send(page, "Also list the ghosts");
      const second = page.locator("[data-turn]").nth(1);
      await expect(second.locator('[data-role="message"]')).toHaveText("Also list the ghosts", T);
      await expect(second).toContainText("waits for the reply above");
      const mine = await second.boundingBox();
      const firstBox = await first.boundingBox();
      if (!mine || !firstBox || mine.y < firstBox.y + firstBox.height - 1) throw new Error("FAIL: the second message is not below the first reply");
      await expect(first).toContainText("part two", T);
      await expect(second).not.toContainText("part two");
      const late = await first.locator('[data-part]').last().boundingBox();
      const msg2 = await second.locator('[data-role="message"]').boundingBox();
      if (!late || !msg2 || late.y + late.height > msg2.y) throw new Error("FAIL: the late reply part is not above the second message");
      await expect(second).not.toContainText("waits for the reply above", T);
      await expect(second.locator('[data-part="text"]')).toHaveText("for the second", T);
      await expect(page.locator("[data-turn]")).toHaveCount(2);
    } else if (step === "23.3") {
      play([
        init,
        ...tool("t1", "Read", { file_path: "src/a.ts" }, "file text"),
        ...tool("t2", "Glob", { pattern: "*.ts" }, "a.ts"),
        ...tool("t3", "Bash", { command: "werk show retry\nsleep 8" }),
        wait(30000),
        ...text("m9", "never"),
        result(),
      ]);
      await send(page, "look around");
      const run = page.locator("[data-run]");
      await expect(run).toHaveCount(1, T);
      await expect(run.locator("[data-run-line]")).toHaveText("Bash werk show retry", T);
      await expect(run).toContainText("3");
      await expect(run).not.toHaveAttribute("open", "");
      const timer = run.locator("[data-timer]");
      await expect(timer).toBeVisible();
      const t0 = await timer.textContent();
      await expect(timer).not.toHaveText(t0 as string, { timeout: 5000 });
      await run.locator("summary").click();
      await expect(run.locator("[data-call]")).toHaveCount(3);
      await expect(run).toContainText("src/a.ts");
      await expect(run).toContainText("file text");
      await expect(run).toContainText("*.ts");
      await expect(run).toContainText("werk show retry");
      const stop = page.getByRole("button", { name: "Stop the turn" });
      await expect(stop).toHaveAttribute("data-icon", "dot");
      await stop.hover();
      await expect(stop).toHaveAttribute("data-icon", "stop");
      await stop.click();
      await expect(page.locator('[data-turn-state="idle"]')).toBeVisible(T);
      await expect(page.getByRole("button", { name: "Stop the turn" })).toHaveCount(0);
      await expect(headerText(page)).not.toHaveText(/ · \d+s · .* tokens$/);
      await expect(page.locator("[data-turn]")).not.toContainText("never");
      await page.locator('[data-pulse="still"]').hover();
      await expect(page.locator('[data-icon="stop"]')).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Stop the turn" })).toHaveCount(0);
    } else if (step === "23.4") {
      play([init, ...text("m1", "unused"), result()]);
      await stopServer();
      await send(page, "Retry the build");
      const toast = page.locator("[data-toast]");
      await expect(toast).toBeVisible(T);
      const reason = ((await toast.textContent()) ?? "").replace("⚠", "").trim();
      if (reason.length < 5) throw new Error(`FAIL: the toast gives no reason: ${JSON.stringify(reason)}`);
      await expect(composer(page)).toHaveValue("Retry the build");
      await expect(page.locator("[data-turn]")).toHaveCount(0);
      await expect(page.locator('[data-role="message"]')).toHaveCount(0);
      await expect(toast).toHaveCount(0, { timeout: 8000 });
      await expect(composer(page)).toHaveValue("Retry the build");
    } else if (step === "23.5") {
      play([init, ...text("m1", "ok"), result()]);
      const empty = page.locator('[data-state="empty"]');
      await expect(empty.locator("p").first()).not.toBeEmpty();
      const heading = ((await empty.locator("p").first().textContent()) ?? "").trim();
      if (heading.length === 0 || heading.length > 80) throw new Error(`FAIL: heading: ${heading}`);
      await expect(empty.getByRole("button", { name: "Explain this card" })).toBeVisible();
      await empty.getByRole("button", { name: "Explain this card" }).click();
      await expect(composer(page)).toHaveValue("Explain this card");
      await Bun.sleep(1500);
      await expect(page.locator("[data-turn]")).toHaveCount(0);
      await expect(page.locator('[data-role="message"]')).toHaveCount(0);
      await composer(page).press("Enter");
      await expect(page.locator('[data-role="message"]')).toHaveText("Explain this card", T);
      await expect(page.getByRole("button", { name: "Explain this card" })).toHaveCount(0);
      await expect(page.locator('[data-state="empty"]')).toHaveCount(0);
    } else throw new Error(`unknown step ${step}`);
    console.log(`ok ${step}`);
  } finally {
    await browser.close();
  }
}

let code = 0;
try {
  await main();
} catch (e) {
  console.error(String((e as Error).message ?? e).slice(0, 2500));
  code = 1;
} finally {
  await stopServer();
  rmSync(scratch, { recursive: true, force: true });
  rmSync(home, { recursive: true, force: true });
}
process.exit(code);
