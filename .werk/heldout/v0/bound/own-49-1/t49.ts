// v0/49 browser steps: a real server on a copy of the base project, a held-out chat agent, Playwright.
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { chromium, type Page } from "@playwright/test";

const root = process.env.WERK_ROOT as string;
const work = process.env.WERK_WORK as string;
const scenario = process.argv[2] as string;
const here = `${root}/.werk-heldout`;
const main = `${root}/server/cli/main.ts`;
const dir = mkdtempSync(join(tmpdir(), "t49-"));
const env = {
  ...process.env,
  PATH: [`${here}/t49-bin`, ...(process.env.PATH ?? "").split(delimiter)].join(delimiter),
  WERK_T49_DIR: dir,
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

const sid = { session_id: "t49-session" };
let pushes = 0;
let msgs = 0;
/** The agent prints these event lines on its own. */
function push(...events: unknown[]): void {
  pushes += 1;
  writeFileSync(
    `${dir}/push/${String(pushes).padStart(4, "0")}.jsonl`,
    `${events.map((e) => JSON.stringify(e)).join("\n")}\n`,
  );
}
/** The agent finishes one text message. */
function say(text: string): void {
  msgs += 1;
  push(
    { type: "assistant", ...sid, message: { id: `p${msgs}`, content: [{ type: "text", text }] } },
    { type: "result", ...sid, is_error: false, duration_ms: 1000, total_cost_usd: 0.01 },
  );
}
const inbox = (): string[] => {
  try {
    return readFileSync(`${dir}/inbox.jsonl`, "utf8").split("\n").filter(Boolean);
  } catch {
    return [];
  }
};

function chatLog(): any[] {
  const out: any[] = [];
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.name === "node_modules" || e.name === ".git") continue;
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".jsonl") && p.includes("chat")) {
        for (const l of readFileSync(p, "utf8").split("\n")) {
          try { out.push(JSON.parse(l)); } catch {}
        }
      }
    }
  };
  walk(work);
  return out;
}
const PNG = [
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1,
  0, 0, 0, 1, 8, 6, 0, 0, 0, 0x1f, 0x15, 0xc4, 0x89, 0, 0, 0, 0x0d, 0x49, 0x44, 0x41, 0x54, 0x78,
  0x9c, 0x63, 0xf8, 0xff, 0xff, 0x3f, 0, 5, 0xfe, 2, 0xfe, 0xa7, 0x35, 0x81, 0x84, 0, 0, 0, 0, 0x49,
  0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
];
async function paste(page: Page): Promise<void> {
  await page.getByRole("textbox", { name: "Message" }).focus();
  await page.evaluate((bytes) => {
    const data = new DataTransfer();
    data.items.add(new File([new Uint8Array(bytes)], "shot.png", { type: "image/png" }));
    const box = document.querySelector('[data-part="composer"]') as HTMLElement;
    box.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
    );
  }, PNG);
}

const port = await freePort();
const base = `http://127.0.0.1:${port}`;
const browser = await chromium.launch();
let failure: unknown;
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  const composer = page.getByRole("textbox", { name: "Message" });
  const buttons = page.locator('[data-part="next-button"]');
  await startServer(port);
  // The conversation is open when the agent has answered one message.
  await page.goto(`${base}/v/map/how`);
  await composer.waitFor();
  await composer.pressSequentially("hello");
  await composer.press("Enter");
  await page.getByText("Hi back").first().waitFor({ timeout: T });
  await composer.fill("");

  const labels = async () => (await buttons.allTextContents()).map((t) => t.trim());
  const lastDone = async (text: string) => {
    say(text);
    await page.getByText(text.split("\n")[0] as string, { exact: false }).last().waitFor({ timeout: T });
    await Bun.sleep(700);
  };
  if (scenario === "49.1") {
    say('Ready.\n\nNext: reply "go, 1" or "go, 2".');
    await buttons.first().waitFor({ timeout: T });
    await Bun.sleep(500);
    const l = await labels();
    check(JSON.stringify(l) === JSON.stringify(["go, 1", "go, 2"]), `buttons: ${JSON.stringify(l)}`);
    check((await page.locator("button", { hasText: /go, [12]/ }).count()) === 2, "other buttons");
  } else if (scenario === "49.2") {
    say('Ready.\n\nNext: reply "go, 1" or "go, 2".');
    await buttons.first().waitFor({ timeout: T });
    await composer.fill("half-written note");
    await buttons.filter({ hasText: "go, 2" }).click();
    await page.locator('[data-part="message"]', { hasText: "go, 2" }).first().waitFor({ timeout: T });
    check((await composer.inputValue()) === "half-written note", `composer: ${await composer.inputValue()}`);
    for (let i = 0; i < 100 && !chatLog().some((l) => l.text === "go, 2"); i++) await Bun.sleep(100);
    const g = chatLog().find((l) => l.text === "go, 2" && l.kind === "spoken");
    check(g, `no log line for go, 2: ${JSON.stringify(chatLog().slice(-4))}`);
    check(g.button === true, `button flag: ${JSON.stringify(g)}`);
    await composer.fill("thanks");
    await composer.press("Enter");
    await page.locator('[data-part="message"]', { hasText: "thanks" }).first().waitFor({ timeout: T });
    await Bun.sleep(700);
    check((await buttons.count()) === 0, `buttons left: ${await buttons.count()}`);
    for (let i = 0; i < 100 && !chatLog().some((l) => l.text === "thanks"); i++) await Bun.sleep(100);
    const t = chatLog().find((l) => l.text === "thanks" && l.kind === "spoken");
    check(t, "no log line for thanks");
    check(t.button === false, `thanks button flag: ${JSON.stringify(t)}`);
  } else if (scenario === "49.3") {
    await lastDone('First.\n\nNext: click ✓ on the card, or say "next".');
    let l = await labels();
    check(JSON.stringify(l) === '["next"]', `first: ${JSON.stringify(l)}`);
    await lastDone("Second.\n\nNext: pick 1, 2 or 3.");
    l = await labels();
    check(JSON.stringify(l) === '["1","2","3"]', `second: ${JSON.stringify(l)}`);
    await lastDone("Third.\n\nNext: pick option A.");
    check((await buttons.count()) === 0, `third: ${JSON.stringify(await labels())}`);
  } else if (scenario === "49.4") {
    await lastDone('So the title should say "paused".\n\nNext: merge it');
    check((await buttons.count()) === 0, `buttons: ${JSON.stringify(await labels())}`);
    await composer.fill("still typing");
    check((await composer.inputValue()) === "still typing", "composer not editable");
    await composer.press("Enter");
    await page.locator('[data-part="message"]', { hasText: "still typing" }).first().waitFor({ timeout: T });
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
