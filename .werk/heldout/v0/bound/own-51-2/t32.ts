// v0/32 browser steps: a real server on a copy of the base project, a held-out chat agent, Playwright.
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { chromium, type Page } from "@playwright/test";

const root = process.env.WERK_ROOT as string;
const scenario = process.argv[2] as string;
const here = `${root}/.werk-heldout`;
const main = `${root}/server/cli/main.ts`;
const dir = mkdtempSync(join(tmpdir(), "t32-"));
const scenarioName: Record<string, string> = {
  "32.1": "retry",
  "32.2": "login",
  "32.3": "late",
  "32.4": "long",
  "32.5": "hold",
};
const env = {
  ...process.env,
  PATH: [`${here}/t32-bin`, ...(process.env.PATH ?? "").split(delimiter)].join(delimiter),
  WERK_T32_SCENARIO: scenarioName[scenario] ?? "normal",
  WERK_T32_DIR: dir,
};
const NOT_DELIVERED = "Your message was not delivered. Send it again.";
const T = 10000;

type Rec = { type: string; launch: number; args?: string[]; text?: string };
const records = (): Rec[] =>
  existsSync(`${dir}/launches.jsonl`)
    ? readFileSync(`${dir}/launches.jsonl`, "utf8")
        .split("\n")
        .filter((l) => l.trim() !== "")
        .map((l) => JSON.parse(l) as Rec)
    : [];
const launches = () => records().filter((r) => r.type === "launch");
const messages = (launch: number) => records().filter((r) => r.type === "message" && r.launch === launch);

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
async function send(page: Page, text: string) {
  const composer = page.getByRole("textbox", { name: "Message" });
  await composer.fill(text);
  await composer.press("Enter");
}
const dead = (page: Page) => page.locator('[data-row="chat-header"] [data-part="dead"]');
const waitDead = (page: Page) => dead(page).waitFor({ timeout: T });
const waitAlive = (page: Page) => dead(page).waitFor({ state: "detached", timeout: T });
const waitLaunches = async (n: number) => {
  for (let i = 0; i < 100 && launches().length < n; i++) await Bun.sleep(100);
  check(launches().length === n, `expected ${n} launches, saw ${launches().length}`);
};

const port = await freePort();
const base = `http://127.0.0.1:${port}`;
const browser = await chromium.launch();
let failure: unknown;
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  const composer = page.getByRole("textbox", { name: "Message" });
  await startServer(port);
  await page.goto(`${base}/v/map/what`);
  await composer.waitFor();

  if (scenario === "32.1") {
    await send(page, "Hello");
    await page.locator('[data-part="reply"]', { hasText: "Hi back" }).waitFor({ timeout: T });
    await waitLaunches(2);
    const [a, b] = launches();
    check(JSON.stringify(a?.args) === JSON.stringify(b?.args), `same launch arguments (same session): ${JSON.stringify([a?.args, b?.args])}`);
    const m1 = messages(1);
    const m2 = messages(2);
    check(m1.length === 1 && m2.length === 1 && m1[0]?.text === m2[0]?.text, `same message: ${JSON.stringify([m1, m2])}`);
    check(m2[0]?.text?.includes("Hello"), "the message is Hello");
    check((await dead(page).count()) === 0, "no dead mark");
    check(!(await page.locator("body").innerText()).includes(NOT_DELIVERED), "no not-delivered line");
  } else if (scenario === "32.2") {
    await send(page, "Hello");
    await waitDead(page);
    check(launches().length === 1, `launched once: ${launches().length}`);
    const error = "Error: not logged in. Run /login to sign in.";
    const alert = page.locator('[data-part="dead-error"]');
    check((await alert.textContent())?.includes(error), `whole login error in the pane: ${await alert.textContent()}`);
    const turn = page.locator("[data-turn]").first();
    check((await turn.locator('[data-part="message"]').innerText()) === "Hello", "message in the thread");
    check((await turn.innerText()).includes(NOT_DELIVERED), `not-delivered line under the message: ${await turn.innerText()}`);
    const header = await page.locator('[data-row="chat-header"]').innerText();
    check(header.includes("agent exited") && (await page.locator('[data-row="chat-header"] [data-part="state"]').count()) === 1, `dead mark beside the state: ${header}`);
    await send(page, "Hello again");
    await waitLaunches(2);
    await waitAlive(page);
    await page.locator('[data-part="reply"]', { hasText: "Hi back" }).waitFor({ timeout: T });
  } else if (scenario === "32.3") {
    await send(page, "First message");
    await page.getByText("Part of a reply").waitFor({ timeout: T });
    await send(page, "Second message");
    await page.locator('[data-part="waits"]').waitFor({ timeout: T });
    writeFileSync(`${dir}/die`, "");
    await waitDead(page);
    check(launches().length === 1, `the agent is not launched again: ${launches().length}`);
    const turns = page.locator("[data-turn]");
    check((await turns.count()) === 2, `two turns: ${await turns.count()}`);
    const first = await turns.nth(0).innerText();
    const second = await turns.nth(1).innerText();
    check(first.includes("the agent exited before the reply ended") && first.includes(NOT_DELIVERED), `first turn: ${first}`);
    check(second.includes("the agent exited before this message got an answer") && second.includes(NOT_DELIVERED), `second turn: ${second}`);
    check(!second.includes("the agent exited before the reply ended"), "lines differ");
    check((await page.locator('[data-part="dead-error"]').textContent())?.includes("agent crashed: out of memory"), "whole error in the pane");
    check((await page.locator('[data-part="message"]').count()) === 2, "both messages stay");
    await page.reload();
    await composer.waitFor();
    await waitDead(page);
    check((await page.locator('[data-part="message"]').count()) === 2, "both messages stay after reload");
    await send(page, "Third message");
    await waitLaunches(2);
    await waitAlive(page);
    await page.locator('[data-part="reply"]', { hasText: "Hi back" }).waitFor({ timeout: T });
    const m2 = messages(2);
    check(m2.length === 1 && m2[0]?.text?.includes("Third message") && !m2[0]?.text?.includes("Second message"), `new agent got only the new message: ${JSON.stringify(m2)}`);
  } else if (scenario === "32.4") {
    await send(page, "Hello");
    await waitDead(page);
    const alert = page.locator('[data-part="dead-error"]');
    const details = alert.locator("details");
    check((await details.count()) === 1, "the error is behind a disclosure");
    check(!(await details.evaluate((d) => (d as HTMLDetailsElement).open)), "the disclosure is closed");
    check(!(await alert.locator("pre").isVisible()), "the error text is folded");
    await details.locator("summary").click();
    await alert.locator("pre").waitFor({ state: "visible", timeout: T });
    const shown = (await alert.locator("pre").textContent()) ?? "";
    check(shown.startsWith("Error: invalid API key: the key was revoked"), `starts with the first line: ${shown.slice(0, 80)}`);
    check(shown.includes("frame29") && shown.trimEnd().endsWith("LAST LINE OF THE ERROR"), "whole output");
    check(launches().length === 1, "no retry");
  } else if (scenario === "32.5") {
    await send(page, "Work on it");
    await page.getByText("Working on it").waitFor({ timeout: T });
    server?.kill("SIGTERM");
    await server?.exited;
    await startServer(port);
    await page.goto(`${base}/v/map/what`);
    await composer.waitFor();
    await Bun.sleep(1500);
    check((await dead(page).count()) === 0, "no dead mark");
    for (const part of ["dead-error", "exit", "error"]) {
      check((await page.locator(`[data-part="${part}"]`).count()) === 0, `no ${part} in the pane`);
    }
    check(!(await page.locator("body").innerText()).includes(NOT_DELIVERED), "no not-delivered line");
    await send(page, "Again");
    await page.locator('[data-part="reply"]', { hasText: "Hi back" }).waitFor({ timeout: T });
    await waitLaunches(2);
    const args = launches()[1]?.args ?? [];
    const at = args.indexOf("--resume");
    check(at >= 0 && args[at + 1] === "t32-session", `resumed the stored conversation: ${args.join(" ")}`);
    check((await dead(page).count()) === 0, "no dead mark after the answer");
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
