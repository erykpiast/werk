// v0/36 browser steps: a real server on a copy of the base project, a held-out chat agent, Playwright.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { chromium, type Page } from "@playwright/test";

const root = process.env.WERK_ROOT as string;
const work = process.env.WERK_WORK as string;
const scenario = process.argv[2] as string;
const here = `${root}/.werk-heldout`;
const main = `${root}/server/cli/main.ts`;
const dir = mkdtempSync(join(tmpdir(), "t36-"));
const env = {
  ...process.env,
  PATH: [`${here}/t36-bin`, ...(process.env.PATH ?? "").split(delimiter)].join(delimiter),
  WERK_T36_COMMANDS: scenario === "36.6" ? "review" : "review,compact",
  WERK_T36_DIR: dir,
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
async function werk(...args: string[]): Promise<void> {
  const p = Bun.spawn([process.execPath, main, ...args], { cwd: work, stdout: "pipe", stderr: "pipe", env });
  const code = await p.exited;
  if (code !== 0) throw new Error(`werk ${args.join(" ")} exit ${code}: ${await new Response(p.stdout).text()}${await new Response(p.stderr).text()}`);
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
const menu = (page: Page) => page.locator('[data-part="composer-menu"]');
const rows = async (page: Page) =>
  page.locator('[data-part="composer-menu"] [role="option"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-item")));
async function startAgent(page: Page) {
  const composer = page.getByRole("textbox", { name: "Message" });
  await composer.pressSequentially("hello");
  await composer.press("Enter");
  await page.locator("[data-turn]").first().waitFor({ timeout: T });
  await page.getByText("Hi back").first().waitFor({ timeout: T });
  await composer.fill("");
}
async function caretOf(page: Page): Promise<[number, number]> {
  return page.getByRole("textbox", { name: "Message" }).evaluate((el) => {
    const t = el as HTMLTextAreaElement;
    return [t.selectionStart, t.selectionEnd] as [number, number];
  });
}

const port = await freePort();
const base = `http://127.0.0.1:${port}`;
const browser = await chromium.launch();
let failure: unknown;
try {
  if (scenario === "36.5") {
    // The base map already holds a card "how"; the step's map holds only the two cards it names.
    await werk("remove", "how", "--actor", "you");
    await werk("add", "how-stack", "--title", "Storage stack", "--why", "reason", "--status", "open", "--who", "you");
    await werk("accept", "how-stack", "--actor", "you");
    await werk("add", "storage", "--title", "How we store things", "--why", "reason", "--status", "open", "--who", "you");
    await werk("accept", "storage", "--actor", "you");
  }
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  const composer = page.getByRole("textbox", { name: "Message" });
  await startServer(port);
  await page.goto(`${base}/v/map/what`);
  await composer.waitFor();

  if (scenario === "36.1") {
    await startAgent(page);
    await composer.click();
    await composer.pressSequentially("/");
    await menu(page).waitFor({ timeout: T });
    const r = await rows(page);
    check(r.includes("review") && r.includes("compact"), `rows: ${JSON.stringify(r)}`);
    const mb = await menu(page).boundingBox();
    const cb = await composer.boundingBox();
    check(mb && cb && mb.y + mb.height <= cb.y + 1, `menu above composer: ${JSON.stringify([mb, cb])}`);
  } else if (scenario === "36.2") {
    await startAgent(page);
    await composer.click();
    await composer.pressSequentially("/RE");
    await menu(page).waitFor({ timeout: T });
    const r = await rows(page);
    check(r.length === 1 && r[0] === "review", `rows: ${JSON.stringify(r)}`);
    check((await page.locator('[data-part="composer-menu"] [data-item="compact"]').count()) === 0, "compact listed");
    await composer.press("Escape");
    await menu(page).waitFor({ state: "detached", timeout: T });
    check((await composer.inputValue()) === "/RE", `composer: ${await composer.inputValue()}`);
  } else if (scenario === "36.3") {
    await composer.click();
    await composer.pressSequentially("/");
    await Bun.sleep(1000);
    check((await menu(page).count()) === 0, "menu appeared before the agent started");
  } else if (scenario === "36.4") {
    await startAgent(page);
    await composer.click();
    await composer.pressSequentially("/src/app");
    await Bun.sleep(500);
    check((await menu(page).count()) === 0, "menu for /src/app");
    await composer.fill("");
    await composer.pressSequentially("`/");
    await Bun.sleep(500);
    check((await menu(page).count()) === 0, "menu after backtick");
    await composer.fill("");
    await composer.pressSequentially("see /");
    await menu(page).waitFor({ timeout: T });
    const r = await rows(page);
    check(r.length === 2, `rows: ${JSON.stringify(r)}`);
  } else if (scenario === "36.5") {
    await composer.click();
    await composer.pressSequentially("Please read #how");
    await menu(page).waitFor({ timeout: T });
    const r = await rows(page);
    check(r[0] === "how-stack", `rows: ${JSON.stringify(r)}`);
    check(r.includes("storage"), `title match listed: ${JSON.stringify(r)}`);
    await composer.press("ArrowDown");
    await composer.press("ArrowUp");
    await composer.press("Enter");
    check((await composer.inputValue()) === "Please read #how-stack ", `composer: ${JSON.stringify(await composer.inputValue())}`);
    const len = "Please read #how-stack ".length;
    const c = await caretOf(page);
    check(c[0] === len && c[1] === len, `caret: ${c}`);
    check((await menu(page).count()) === 0, "menu still open");
    await composer.pressSequentially("now");
    check((await composer.inputValue()) === "Please read #how-stack now", `composer: ${JSON.stringify(await composer.inputValue())}`);
  } else if (scenario === "36.6") {
    await startAgent(page);
    await composer.click();
    await composer.pressSequentially("#");
    await Bun.sleep(500);
    check((await rows(page)).length === 0, "bare hash lists cards");
    await composer.fill("");
    await composer.pressSequentially("/re");
    await menu(page).waitFor({ timeout: T });
    await composer.press("Tab");
    check((await composer.inputValue()) === "/review ", `composer: ${JSON.stringify(await composer.inputValue())}`);
    const c = await caretOf(page);
    check(c[0] === 8 && c[1] === 8, `caret: ${c}`);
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
