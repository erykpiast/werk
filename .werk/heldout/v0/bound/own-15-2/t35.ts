// v0/35 browser steps: a real server on a copy of the base project, a held-out chat agent, Playwright.
import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { chromium, type Page } from "@playwright/test";

const root = process.env.WERK_ROOT as string;
const work = process.env.WERK_WORK as string;
const scenario = process.argv[2] as string;
const here = `${root}/.werk-heldout`;
const main = `${root}/server/cli/main.ts`;
const dir = mkdtempSync(join(tmpdir(), "t35-"));
const env = {
  ...process.env,
  PATH: [`${here}/t35-bin`, ...(process.env.PATH ?? "").split(delimiter)].join(delimiter),
  WERK_T35_SCENARIO: "normal",
  WERK_T35_DIR: dir,
};
const T = 10000;
const PNG = [
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1,
  0, 0, 0, 1, 8, 6, 0, 0, 0, 0x1f, 0x15, 0xc4, 0x89, 0, 0, 0, 0x0d, 0x49, 0x44, 0x41, 0x54, 0x78,
  0x9c, 0x63, 0xf8, 0xff, 0xff, 0x3f, 0, 5, 0xfe, 2, 0xfe, 0xa7, 0x35, 0x81, 0x84, 0, 0, 0, 0, 0x49,
  0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
];

type Rec = { type: string; launch: number; text?: string };
const records = (): Rec[] =>
  existsSync(`${dir}/launches.jsonl`)
    ? readFileSync(`${dir}/launches.jsonl`, "utf8")
        .split("\n")
        .filter((l) => l.trim() !== "")
        .map((l) => JSON.parse(l) as Rec)
    : [];
const messages = () => records().filter((r) => r.type === "message");
const waitMessages = async (n: number) => {
  for (let i = 0; i < 100 && messages().length < n; i++) await Bun.sleep(100);
  check(messages().length === n, `expected ${n} agent messages, saw ${messages().length}`);
};
function storedFiles(): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.name === "node_modules" || e.name === ".git") continue;
      const p = join(d, e.name);
      if (e.isDirectory()) {
        if (e.name === "attachments") {
          for (const f of readdirSync(p)) if (f !== ".gitignore") out.push(join(p, f));
        } else walk(p);
      }
    }
  };
  walk(work);
  return out;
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

type File = { name: string; type: string; text?: string; bytes?: number[]; size?: number };
const build = (f: File) => {
  const body: BlobPart[] = f.text !== undefined ? [f.text] : [new Uint8Array(f.bytes ?? [])];
  if (f.size !== undefined) body.push(new Uint8Array(f.size));
  return new File(body, f.name, { type: f.type });
};
async function paste(page: Page, file: File) {
  await page.getByRole("textbox", { name: "Message" }).focus();
  await page.evaluate(
    ([f, src]) => {
      const make = new Function("f", `return (${src})(f)`) as (f: unknown) => File;
      const data = new DataTransfer();
      data.items.add(make(f));
      const box = document.querySelector('[data-part="composer"]') as HTMLElement;
      box.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    },
    [file, build.toString()] as const,
  );
}
async function drop(page: Page, file: File) {
  await page.evaluate(
    ([f, src]) => {
      const make = new Function("f", `return (${src})(f)`) as (f: unknown) => File;
      const data = new DataTransfer();
      data.items.add(make(f));
      const pane = document.querySelector('[data-island="chat"]') as HTMLElement;
      pane.dispatchEvent(new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true }));
    },
    [file, build.toString()] as const,
  );
}
async function send(page: Page, text: string) {
  const composer = page.getByRole("textbox", { name: "Message" });
  await composer.pressSequentially(text);
  await composer.press("Enter");
}

const port = await freePort();
const base = `http://127.0.0.1:${port}`;
const browser = await chromium.launch();
let failure: unknown;
const chips = (page: Page) => page.locator('[data-part="chip"]');
const composerOf = (page: Page) => page.getByRole("textbox", { name: "Message" });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  const composer = composerOf(page);
  await startServer(port);
  await page.goto(`${base}/v/map/what`);
  await composer.waitFor();
  const png = (name: string): File => ({ name, type: "image/png", bytes: PNG });

  if (scenario === "35.1") {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    await page.route("**/api/chat/image", async (route) => {
      await gate;
      await route.continue();
    });
    await paste(page, png("shot.png"));
    check((await composer.inputValue()) === "[Image #1]", `composer text: ${await composer.inputValue()}`);
    await chips(page).first().waitFor({ timeout: T });
    check((await chips(page).count()) === 1, "one chip");
    check((await chips(page).locator('[data-part="spinner"]').count()) === 1, "spinner shows while uploading");
    release();
    await chips(page).first().and(page.locator('[data-status="done"]')).waitFor({ timeout: T });
    check((await chips(page).locator('[data-part="spinner"]').count()) === 0, "spinner ended");
    await send(page, " look at this");
    await page.locator('[data-part="message-image"]').first().waitFor({ timeout: T });
    const fig = await page.locator('[data-part="message-image"]').first().innerText();
    check(fig.includes("Image #1"), `sent message shows image under number 1: ${fig}`);
    await waitMessages(1);
    const text = messages()[0]?.text ?? "";
    const m = text.match(/\[Image #1\] is the file (\S+)/);
    check(m, `line maps token to a path: ${text}`);
    check(existsSync(m?.[1] as string), `path exists: ${m?.[1]}`);
    check(/open/i.test(text.split("\n").slice(-1)[0] ?? ""), `line asks the agent to open the file: ${text}`);
  } else if (scenario === "35.2") {
    await paste(page, { name: "notes.png", type: "image/png", text: "just words" });
    await chips(page).first().waitFor({ timeout: T });
    const reason = await page.locator('[data-part="chip-reason"]').first().innerText();
    check(/not a PNG, JPEG, GIF or WebP image/.test(reason), `reason: ${reason}`);
    await send(page, " hello");
    await waitMessages(1);
    const text = messages()[0]?.text ?? "";
    check(!text.includes("is the file") && !/Image #\d+\] is/.test(text), `no image line: ${text}`);
    await page.locator("[data-turn]").first().waitFor({ timeout: T });
    check((await page.locator('[data-part="message-image"]').count()) === 0, "no image shown");
  } else if (scenario === "35.3") {
    let uploads = 0;
    page.on("request", (r) => {
      if (r.url().includes("/api/chat/image") && r.method() === "POST") uploads++;
    });
    await drop(page, { name: "big.png", type: "image/png", bytes: PNG, size: 21 * 1024 * 1024 });
    await chips(page).first().waitFor({ timeout: T });
    const reason = await page.locator('[data-part="chip-reason"]').first().innerText();
    check(reason.includes("20 MB"), `reason: ${reason}`);
    await Bun.sleep(500);
    check(uploads === 0, `uploads: ${uploads}`);
    check(storedFiles().length === 0, `stored: ${storedFiles()}`);
    await send(page, " hello");
    await waitMessages(1);
    const text = messages()[0]?.text ?? "";
    check(!text.includes("is the file"), `no image line: ${text}`);
  } else if (scenario === "35.4") {
    await paste(page, png("a.png"));
    await chips(page).nth(0).and(page.locator('[data-status="done"]')).waitFor({ timeout: T });
    await paste(page, png("b.png"));
    await page.locator('[data-part="chip"][data-status="done"]').nth(1).waitFor({ timeout: T });
    check((await composer.inputValue()) === "[Image #1][Image #2]", `composer: ${await composer.inputValue()}`);
    check((await chips(page).count()) === 2, "two chips");
    const names = await chips(page).locator("img").evaluateAll((els) => els.map((e) => (e as HTMLImageElement).src));
    await page.getByRole("button", { name: "Remove Image #1" }).click();
    check((await chips(page).count()) === 1, "one chip remains");
    const v = await composer.inputValue();
    check(v === "[Image #1]", `composer after removal: ${v}`);
    await send(page, " x");
    await waitMessages(1);
    const text = messages()[0]?.text ?? "";
    const lines = text.match(/\[Image #\d+\] is the file \S+/g) ?? [];
    check(lines.length === 1 && lines[0]?.startsWith("[Image #1] is the file"), `lines: ${text}`);
    const path = lines[0]?.split(" is the file ")[1] as string;
    const secondName = (names[1] ?? "").split("/").pop() as string;
    check(path.endsWith(decodeURIComponent(secondName)), `maps to second image ${secondName}: ${path}`);
    await page.locator('[data-part="message-image"]').first().waitFor({ timeout: T });
    check((await page.locator('[data-part="message-image"]').count()) === 1, "one image shown");
    const fig = await page.locator('[data-part="message-image"]').first().innerText();
    check(fig.includes("Image #1"), `under number 1: ${fig}`);
  } else if (scenario === "35.5") {
    const res = await fetch(`${base}/api/chat/send`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        text: "hello [Image #1]",
        turn: "t-forged",
        images: [{ n: 1, name: "1700000000000-abcdef012345.png" }],
      }),
    });
    check(res.status >= 400 && res.status < 500, `server refuses: ${res.status} ${await res.text()}`);
    await Bun.sleep(1000);
    check(messages().length === 0, `no turn started: ${JSON.stringify(messages())}`);
    await page.goto(`${base}/v/map/what`);
    await composer.waitFor();
    await Bun.sleep(500);
    check((await page.locator('[data-part="message-image"]').count()) === 0, "no image in chat");
    check((await page.locator("[data-turn]").count()) === 0, "no turn in chat");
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
