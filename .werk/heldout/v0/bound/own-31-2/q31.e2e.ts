// Held-out steps of v0/31: the chat header's model and effort selectors, the context pie and the clear.
// Each test starts this checkout's server on a copy of the base project, with the fake agent first on the search list.
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { expect, type Page, test } from "@playwright/test";

const ROOT = process.env.WERK_ROOT as string;
const BASE = process.env.WERK_BASE as string;
const FAKE_BIN = join(ROOT, "testing", "fake-agent", "bin");

type Step = Record<string, unknown>;
const line = (event: Record<string, unknown>): Step => ({ event });
const stream = (event: Record<string, unknown>): Step => line({ type: "stream_event", event });
const init = line({ type: "system", subtype: "init", session_id: "q31-session" });
const result = line({ type: "result", subtype: "success", is_error: false, total_cost_usd: 0.1, duration_ms: 1000 });
const wait = (ms: number): Step => ({ wait: ms });
const text = (id: string, words: string): Step[] => [
  stream({ type: "message_start", message: { id } }),
  stream({ type: "content_block_start", index: 0, content_block: { type: "text" } }),
  stream({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: words } }),
  line({ type: "assistant", message: { id, content: [{ type: "text", text: words }] } }),
];
/** The context in use after one model call. */
const usage = (id: string, tokens: number): Step =>
  line({ type: "assistant", message: { id, content: [{ type: "text", text: "ok" }], usage: { input_tokens: tokens } } });

interface Werk {
  url: string;
  dir: string;
  play: (...replies: Step[][]) => void;
  launches: () => string[][];
  /** Stops the server and starts it again on the same project folder. Returns the new address. */
  restart: () => Promise<string>;
}

let proc: ChildProcess | undefined;
let scratch = "";

async function startWerk(): Promise<Werk> {
  scratch = realpathSync(mkdtempSync(join(tmpdir(), "werk-q31-")));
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
  const boot = async (): Promise<string> => {
    const child = spawn("bun", [join(ROOT, ".werk-heldout", "q31_core.ts"), dir, process.env.WERK_DIST as string], { cwd: dir, env, stdio: ["ignore", "pipe", "pipe"] });
    proc = child;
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
      child.stdout?.on("data", onData);
      child.stderr?.on("data", onData);
      child.on("exit", (code) => reject(new Error(`werk exited with ${code}:\n${seen}`)));
    });
    child.removeAllListeners("exit");
    return url;
  };
  const url = await boot();
  return {
    url,
    dir,
    play: (...replies) => writeFileSync(script, JSON.stringify({ roles: { chat: { replies } } })),
    launches: () =>
      existsSync(`${script}.launches.jsonl`)
        ? readFileSync(`${script}.launches.jsonl`, "utf8")
            .split("\n")
            .filter(Boolean)
            .map((l) => JSON.parse(l))
            .filter((r: any) => r.kind === "launch")
            .map((r: any) => r.args as string[])
        : [],
    restart: async () => {
      const old = proc as ChildProcess;
      const exited = new Promise<void>((resolve) => old.once("exit", () => resolve()));
      old.kill("SIGTERM");
      await Promise.race([exited, new Promise((r) => setTimeout(r, 8000))]);
      old.kill("SIGKILL");
      return boot();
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
const pick = async (page: Page, control: string, option: string) => {
  await page.getByRole("button", { name: control }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
};
const model = (page: Page) => page.getByRole("button", { name: "Model" });
const effort = (page: Page) => page.getByRole("button", { name: "Effort" });
const pie = (page: Page) => page.locator('[data-slot="context-pie"]');
const flag = (args: string[], name: string) => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
};
/** An operation of the server, called as the page calls it: with the token of the served page. */
async function call(page: Page, name: string, body: unknown): Promise<any> {
  return page.evaluate(
    async ([n, b]) => {
      const token = document.querySelector<HTMLMetaElement>('meta[name="werk-token"]')?.content ?? "";
      const r = await fetch(`/api/${n}`, { method: "POST", headers: { "content-type": "application/json", "x-werk-token": token }, body: JSON.stringify(b) });
      return r.json();
    },
    [name, body] as const,
  );
}
const settingsOf = async (page: Page) => (await call(page, "chat.read", {})).result.settings;

test("31.1 switching to Opus restarts the agent on the same session and the choice survives a restart", async ({ page }) => {
  const werk = await startWerk();
  werk.play([init, ...text("m1", "the first reply"), result]);
  await page.goto(`${werk.url}/map/what`);
  // The selector names the choice "Sonnet + Opus advisor"; its button shows the short name.
  await expect(model(page)).toContainText("Sonnet");
  await expect(effort(page)).toContainText("high");
  await send(page, "hello there");
  await expect(page.locator("[data-turn-end]")).toBeVisible();
  const before = werk.launches().length;
  expect(before).toBe(1);

  await pick(page, "Model", "Opus");
  await expect(model(page)).toContainText("Opus");
  await expect(effort(page)).toContainText("medium");
  await expect.poll(() => werk.launches().length).toBe(2);
  const second = werk.launches()[1] as string[];
  expect(flag(second, "--model")).toBe("claude-opus-5-5");
  expect(flag(second, "--resume")).toBe("q31-session");
  expect(flag(second, "--effort")).toBe("medium");
  await expect(page.locator("[data-turn]")).toHaveCount(1);
  await expect(page.locator("[data-role='message']")).toContainText("hello there");
  await expect(page.locator("[data-part='text']")).toHaveText("the first reply");
  await expect(page.locator("[data-dead-line]")).toHaveCount(0);
  await expect(page.locator('[data-slot="chat-header"] [data-dead]')).toHaveCount(0);

  await pick(page, "Effort", "max");
  await expect(effort(page)).toContainText("max");
  await expect.poll(() => werk.launches().length).toBe(3);
  const third = werk.launches()[2] as string[];
  expect(flag(third, "--resume")).toBe("q31-session");
  expect(flag(third, "--model")).toBe("claude-opus-5-5");
  expect(flag(third, "--effort")).toBe("max");
  await expect(page.locator("[data-dead-line]")).toHaveCount(0);

  const url = await werk.restart();
  await page.goto(`${url}/map/what`);
  await expect(model(page)).toContainText("Opus");
  await expect(effort(page)).toContainText("max");
  expect(werk.launches().length).toBe(3);
});

test("31.2 a switch, an effort change and a clear are refused while a turn is open", async ({ page }) => {
  const werk = await startWerk();
  werk.play([init, ...text("m1", "part one"), wait(3000), ...text("m2", "part two"), result]);
  await page.goto(`${werk.url}/map/what`);
  await expect(model(page)).toContainText("Sonnet");
  await expect(effort(page)).toContainText("high");
  await send(page, "go");
  await expect(page.locator("[data-turn]").first()).toContainText("part one");
  await expect(model(page)).toBeDisabled();
  await expect(effort(page)).toBeDisabled();
  await pie(page).click();
  await expect(page.getByRole("button", { name: "Clear context" })).toBeDisabled();
  await page.keyboard.press("Escape");

  const refused = await call(page, "chat.model", { model: "claude-opus-5-5", advisor: null });
  expect(refused.ok).toBe(false);
  const now = await settingsOf(page);
  expect(now.model).toBe("claude-sonnet-5-5[1m]");
  expect(now.advisor).toBe("claude-opus-5-5");
  expect(now.effort).toBe("high");
  expect(werk.launches().length).toBe(1);

  await expect(page.locator("[data-turn-end]")).toBeVisible();
  await expect(model(page)).toBeEnabled();
  await expect(effort(page)).toBeEnabled();
  await pie(page).click();
  await expect(page.getByRole("button", { name: "Clear context" })).toBeEnabled();
  await page.keyboard.press("Escape");
  await pick(page, "Model", "Opus");
  await expect(model(page)).toContainText("Opus");
  await expect(effort(page)).toContainText("medium");
});

test("31.3 the context pie shows the fill, keeps it across a restart and uses the model's window", async ({ page }) => {
  const werk = await startWerk();
  werk.play([init, usage("u1", 400_000), ...text("m1", "a long turn"), result]);
  await page.goto(`${werk.url}/map/what`);
  await expect(pie(page)).toHaveAttribute("aria-label", "Context 0% full");
  const empty = await settingsOf(page);
  expect(empty.fill).toBe(0);
  expect(empty.window).toBe(1_000_000);

  await send(page, "fill it");
  await expect(page.locator("[data-turn-end]")).toBeVisible();
  await expect(pie(page)).toHaveAttribute("data-band", "yellow");
  await pie(page).click();
  await expect(page.locator('[data-slot="context-percent"]')).toHaveText("40%");
  await page.keyboard.press("Escape");

  const url = await werk.restart();
  await page.goto(`${url}/map/what`);
  await expect(pie(page)).toHaveAttribute("data-band", "yellow");
  await pie(page).click();
  await expect(page.locator('[data-slot="context-percent"]')).toHaveText("40%");
  await page.keyboard.press("Escape");

  await pick(page, "Model", "Opus");
  await expect(model(page)).toContainText("Opus");
  await expect.poll(async () => (await settingsOf(page)).window).toBe(200_000);
  // 400000 tokens over a window of 200000 fills the pie.
  await expect(pie(page)).toHaveAttribute("aria-label", "Context 100% full");
});

test("31.4 a clear empties the chat on every page, and a reload keeps it empty while the log keeps every line", async ({ browser, page }) => {
  const werk = await startWerk();
  werk.play(
    [init, ...text("m1", "reply one"), result],
    [...text("m2", "reply two"), result],
    [...text("m3", "reply three"), result],
    [...text("m4", "reply four"), result],
  );
  const other = await (await browser.newContext()).newPage();
  await page.goto(`${werk.url}/map/what`);
  await other.goto(`${werk.url}/map/what`);
  for (const [i, word] of ["one", "two", "three"].entries()) {
    await send(page, `message ${word}`);
    await expect(page.locator("[data-turn-end]")).toHaveCount(i + 1);
  }
  await expect(other.locator("[data-turn]")).toHaveCount(3);
  const logPath = join(werk.dir, ".werk", "chat", "chat.jsonl");
  const logBefore = readFileSync(logPath, "utf8").split("\n").filter(Boolean);
  expect(logBefore.length).toBeGreaterThanOrEqual(6);
  const launchesBefore = werk.launches().length;

  await pie(page).click();
  await page.getByRole("button", { name: "Clear context" }).click();
  await expect(page.locator("[data-turn]")).toHaveCount(0);
  await expect(other.locator("[data-turn]")).toHaveCount(0);
  for (const p of [page, other]) {
    await expect(model(p)).toContainText("Sonnet");
    await expect(effort(p)).toContainText("high");
    await expect(pie(p)).toHaveAttribute("aria-label", "Context 0% full");
  }

  for (const p of [page, other]) {
    await p.reload();
    await expect(p.locator('[data-state="empty"]')).toBeVisible();
    await expect(p.locator("[data-turn]")).toHaveCount(0);
  }
  const logAfter = readFileSync(logPath, "utf8").split("\n").filter(Boolean);
  expect(logAfter.length).toBeGreaterThanOrEqual(logBefore.length);
  const whole = logAfter.join("\n");
  for (const w of ["message one", "message two", "message three", "reply one", "reply two", "reply three"]) expect(whole).toContain(w);

  await send(page, "a fresh start");
  await expect(page.locator("[data-turn]")).toHaveCount(1);
  await expect(page.locator("[data-turn]").first().locator('[data-part="text"]')).toHaveText("reply four");
  await expect(page.locator("[data-turn]").first()).not.toContainText("message one");
  const launches = werk.launches();
  expect(launches.length).toBeGreaterThan(launchesBefore);
  expect(flag(launches[launches.length - 1] as string[], "--resume")).toBeUndefined();
  await expect(other.locator("[data-turn]")).toHaveCount(1);
});
