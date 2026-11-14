// v0/51 steps: layout, theme and pane width in a real browser on a copy of the base project.
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Page } from "@playwright/test";
import { check, fakeEnv, run, scratch, startServer, work, writeScript, type Server } from "./b_common";

const scenario = process.argv[2] as string;
const root = process.env.WERK_ROOT as string;
const dir = scratch("werk-t51-");
const script = join(dir, "script.json");
let server: Server | undefined;
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
const LONG = "long-card-id-number-2-that-is-far-longer-than-a-person-would-type-in-a-chat";

/** The fixture project of the repository's own browser tests: the longest titles, ids, reasons and bodies. */
function fixtureProject() {
  mkdirSync(join(work, ".werk"), { recursive: true });
  copyFileSync(join(root, "e2e", "fixture", "log.jsonl"), join(work, ".werk", "log.jsonl"));
}

// The two checks below are the checks of the text and control rules, written again here.
const textFit = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const found: string[] = [];
    for (const el of Array.from(document.querySelectorAll("body *"))) {
      if (!(el instanceof HTMLElement)) continue;
      const style = getComputedStyle(el);
      if (style.display === "none" || style.display === "inline" || style.visibility === "hidden") continue;
      if (el.offsetWidth === 0 || el.closest("[aria-hidden='true']")) continue;
      const scrolls = ["auto", "scroll"];
      const label = `<${el.tagName.toLowerCase()} ${el.getAttribute("data-part") ?? ""}> "${(el.textContent ?? "").trim().slice(0, 40)}"`;
      if (el.scrollWidth > el.clientWidth + 1) {
        const truncates = style.textOverflow === "ellipsis" && style.whiteSpace === "nowrap";
        if (truncates) {
          if (!el.getAttribute("title")) found.push(`${label} truncates without a title`);
        } else if (!scrolls.includes(style.overflowX)) found.push(`${label} wider than its box`);
      }
      if (el.scrollHeight > el.clientHeight + 1 && !scrolls.includes(style.overflowY)) found.push(`${label} taller than its box`);
    }
    return found;
  });
const controls = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const found: string[] = [];
    const sel = "button, a[href], input, select, textarea, [role=button], [role=combobox], [role=tab], [role=link]";
    for (const el of Array.from(document.querySelectorAll(sel))) {
      const box = el.getBoundingClientRect();
      if (box.width === 0 || box.height === 0 || getComputedStyle(el).visibility === "hidden" || el.closest("[aria-hidden='true']")) continue;
      const label = `<${el.tagName.toLowerCase()} ${el.getAttribute("aria-label") ?? el.getAttribute("data-part") ?? ""}> "${(el.textContent ?? "").trim().slice(0, 30)}"`;
      const pane = el.closest("[data-pane]")?.getBoundingClientRect();
      if (pane && (box.left < pane.left - 0.5 || box.right > pane.right + 0.5)) found.push(`${label} leaves its pane`);
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue;
      const top = document.elementFromPoint(x, y);
      if (!top || !(top === el || el.contains(top) || top.contains(el))) found.push(`${label} covered`);
    }
    return found;
  });
async function whole(page: Page, where: string) {
  const a = await textFit(page);
  check(a.length === 0, `${where}: text spills: ${a.join("; ")}`);
  const b = await controls(page);
  check(b.length === 0, `${where}: controls: ${b.join("; ")}`);
}
async function bothSchemes(page: Page, where: string) {
  for (const s of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: s });
    await whole(page, `${where} (${s})`);
  }
  await page.emulateMedia({ colorScheme: "light" });
}
async function drag(page: Page, dx: number) {
  const box = await page.locator('[data-part="pane-handle"]').boundingBox();
  if (!box) throw new Error("FAIL: no pane handle");
  const x = box.x + box.width / 2;
  const y = box.y + 200;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y, { steps: 8 });
  await page.mouse.up();
}
const width = (page: Page, pane: "left" | "right") =>
  page.evaluate((n) => (document.querySelector(`[data-pane="${n}"]`) as HTMLElement).offsetWidth, pane);

const sid = { session_id: "t51" };
const stream = (event: unknown) => ({ event: { type: "stream_event", ...sid, event } });
const result = { event: { type: "result", ...sid, is_error: false, duration_ms: 2000, total_cost_usd: 0.04 } };
const working = [
  stream({ type: "message_start", message: { id: "m2", usage: { output_tokens: 7 } } }),
  stream({ type: "content_block_start", index: 0, content_block: { type: "text" } }),
  stream({ type: "content_block_delta", index: 0, delta: { text: "Working" } }),
];
const asks = [
  { ask: { id: "q-call", tool: "Bash", input: { command: "curl example.com" }, reason: "A network call", suggestions: [{ type: "addRules", rules: [{ toolName: "Bash", ruleContent: "curl:*" }], behavior: "allow", destination: "session" }] } },
  { ask: { id: "q-form", tool: "AskUserQuestion", input: { questions: [{ question: "Which store?", header: "Store", multiSelect: false, options: [{ label: "File", description: "One file" }, { label: "Database", description: "A server" }] }] } } },
];
async function send(page: Page, text: string) {
  const composer = page.getByRole("textbox", { name: "Message" });
  await composer.fill(text);
  await composer.press("Enter");
}
async function stopTurn(page: Page) {
  const pulse = page.locator('[data-part="pulse"]');
  await pulse.hover();
  await pulse.locator('[data-part="stop-icon"]').waitFor({ timeout: 15000 });
  await pulse.click();
  await page.locator('[data-part="state"]').filter({ hasText: /^idle$/ }).waitFor({ timeout: 15000 });
}
async function open(path: string, vp = { width: 1400, height: 800 }) {
  server = await startServer(fakeEnv(script));
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: vp });
  await page.goto(`${server.base}${path}`);
  return page;
}

await run(
  async () => {
    if (scenario === "51.1") {
      fixtureProject();
      const page = await open("/map");
      await page.emulateMedia({ colorScheme: "light" });
      await page.locator('[data-slot="view"]').waitFor({ timeout: 15000 });
      await drag(page, 2000);
      check((await width(page, "right")) === 320, `chat width ${await width(page, "right")}`);
      const views: [string, string][] = [
        ["home", "/map"],
        ["card page", `/map/${LONG}`],
        ["deepest card", "/map/long-card-id-number-4-that-is-far-longer-than-a-person-would-type-in-a-chat"],
      ];
      for (const [name, path] of views) {
        await page.goto(`${server?.base}${path}`);
        await page.locator('[data-slot="view"]').waitFor({ timeout: 15000 });
        // a reload keeps the stored width; check it is still the minimum
        check((await width(page, "right")) === 320, `${name}: chat width ${await width(page, "right")}`);
        await page.emulateMedia({ colorScheme: "light" });
        await whole(page, `${name} (light)`);
        await page.emulateMedia({ colorScheme: "dark" });
        await whole(page, `${name} (dark)`);
      }
      // the header
      const header = page.locator("header");
      check((await header.count()) > 0, "no header on the page");
      await whole(page, "header");
    } else if (scenario === "51.2") {
      writeScript(script, { chat: { replies: [working, [result], asks, [result], [{ crash: true }]] } });
      const page = await open("/map");
      await page.locator('[data-slot="view"]').waitFor({ timeout: 15000 });
      await drag(page, 2000);
      check((await width(page, "right")) === 320, `chat width ${await width(page, "right")}`);
      await page.emulateMedia({ colorScheme: "light" });
      const effort = page.locator('[role="combobox"][aria-label="Effort"]');
      check((await effort.count()) === 1, "no effort selector");
      await send(page, "Keep working ".repeat(20));
      await page.locator('[data-part="state"]').filter({ hasText: "writing" }).waitFor({ timeout: 15000 });
      await bothSchemes(page, "running turn");
      await stopTurn(page);
      await send(page, "Ask me things");
      await page.locator('[data-part="ask-bar"]').filter({ hasText: "curl example.com" }).waitFor({ timeout: 15000 });
      await bothSchemes(page, "open question");
      await page.getByRole("button", { name: "Allow once" }).click();
      const form = page.locator('[data-part="ask-form"]');
      await form.filter({ hasText: "One file" }).waitFor({ timeout: 15000 });
      await bothSchemes(page, "open question form");
      await form.getByLabel(/A\. File/).check();
      await page.getByRole("button", { name: "Submit answer" }).click();
      await stopTurn(page);
      await send(page, "Crash now");
      await page.locator('[data-part="dead"]').waitFor({ timeout: 15000 });
      await bothSchemes(page, "dead agent");
    } else if (scenario === "51.3") {
      const page = await open("/map");
      await page.emulateMedia({ colorScheme: "light" });
      await page.locator('[data-slot="view"]').waitFor({ timeout: 15000 });
      const composer = page.getByRole("textbox", { name: "Message" });
      await composer.fill("a draft that must stay");
      await page.evaluate(() => {
        (window as unknown as { marker: string }).marker = "same-document";
      });
      const read = () =>
        page.evaluate(() => {
          const b = getComputedStyle(document.body);
          const title = document.querySelector("h1, h2, [data-part='title']") as Element | null;
          return { bg: b.backgroundColor, text: b.color, title: title ? getComputedStyle(title).color : "" };
        });
      const light = await read();
      await page.emulateMedia({ colorScheme: "dark" });
      const end = Date.now() + 1000;
      let dark = await read();
      while (dark.bg === light.bg && Date.now() < end) dark = await read();
      check(dark.bg !== light.bg, `background unchanged: ${light.bg} -> ${dark.bg}`);
      check(dark.text !== light.text, `text colour unchanged: ${light.text} -> ${dark.text}`);
      check((await composer.inputValue()) === "a draft that must stay", `draft lost: ${await composer.inputValue()}`);
      check((await page.evaluate(() => (window as unknown as { marker: string }).marker)) === "same-document", "page reloaded");
      const toggles = await page
        .locator("button, [role=switch], [role=checkbox], [role=radio], [role=tab], input[type=checkbox], [data-part*=theme i], [aria-label*=theme i], [aria-label*=dark i], [aria-label*=light i]")
        .evaluateAll((els) => els.map((e) => `${e.tagName} ${e.getAttribute("aria-label") ?? ""} ${(e.textContent ?? "").trim()}`));
      const themeish = toggles.filter((t) => /theme|\bdark\b|\blight\b|appearance|colou?r scheme|\bmode\b/i.test(t));
      check(themeish.length === 0, `a theme control exists: ${themeish.join("; ")}`);
    } else if (scenario === "51.4") {
      const page = await open("/map");
      await page.locator('[data-pane="right"]').waitFor({ timeout: 15000 });
      const def = await width(page, "right");
      check(def === 384, `default chat width ${def}`);
      await drag(page, 2000);
      check((await width(page, "right")) === 320, `far right: chat ${await width(page, "right")}`);
      await drag(page, -2000);
      check((await width(page, "left")) === 480, `far left: left ${await width(page, "left")}`);
      // from the default position
      await page.evaluate(() => localStorage.removeItem("werk.chat-width"));
      await page.reload();
      await page.locator('[data-pane="right"]').waitFor({ timeout: 15000 });
      const before = await width(page, "right");
      check(before === def, `reset width ${before}`);
      await drag(page, -200);
      const moved = await width(page, "right");
      check(moved === before + 200, `after the drag ${moved}, before ${before}`);
      await page.reload();
      await page.locator('[data-pane="right"]').waitFor({ timeout: 15000 });
      const after = await width(page, "right");
      check(after === moved, `after the reload ${after}, before ${moved}`);
    } else if (scenario === "51.5") {
      const file = join(work, "client", "t51-probe.tsx");
      const body = (cls: string) => `export function Probe() {\n  return <div className="${cls}">probe</div>;\n}\n`;
      writeFileSync(file, body("text-red-500"));
      const lint = () => Bun.spawnSync(["make", "lint"], { cwd: work, env: process.env as Record<string, string> });
      const first = lint();
      const out = first.stdout.toString() + first.stderr.toString();
      check(first.exitCode !== 0, `lint passed with text-red-500: ${out.slice(-400)}`);
      check(out.includes("t51-probe.tsx"), `output does not name the file: ${out.slice(-600)}`);
      check(/t51-probe\.tsx\D{0,3}2\b/.test(out) || /t51-probe\.tsx:2/.test(out) || /\b2\b.*text-red-500|text-red-500.*\b2\b/.test(out), `output does not name line 2: ${out.slice(-600)}`);
      writeFileSync(file, body("text-foreground"));
      const second = lint();
      check(second.exitCode === 0, `lint fails after the removal: ${(second.stdout.toString() + second.stderr.toString()).slice(-600)}`);
    } else throw new Error(`unknown scenario ${scenario}`);
  },
  async () => {
    await browser?.close();
    await server?.stop();
  },
);
