// Browser steps of the webui group (v0/06, v0/21, v0/44): the real page of a `werk serve` core, driven by Playwright on a copy of the base project.
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Locator, type Page } from "@playwright/test";

const root = process.env.WERK_ROOT as string;
const s2 = process.env.WERK_S2 as string;
const work = process.env.WERK_WORK as string;
const fakeBin = process.env.FAKE_BIN as string;
const scenario = process.argv[2] as string;
const T = 15000;
const check = (cond: unknown, msg: string): void => {
  if (!cond) throw new Error(`FAIL: ${msg}`);
};
const cli = join(root, "core/program/src/cli.ts");
const sh = (args: string[]): string => {
  const r = Bun.spawnSync([process.execPath, cli, ...args], { cwd: work, env: process.env, stdout: "pipe", stderr: "pipe" });
  if (r.exitCode !== 0) throw new Error(`FAIL: werk ${args.join(" ")} exit ${r.exitCode}: ${r.stdout}${r.stderr}`);
  return r.stdout.toString();
};
const real = (id: string, title: string, parent: string, extra: string[] = []) => {
  sh(["add", id, "--title", title, "--why", `Why of ${id}.`, "--parent", parent, ...extra]);
  sh(["accept", id, "--actor", "you"]);
};

// ---- the client build and the server ------------------------------------------------------------------------------------------
const scratch = mkdtempSync(join(tmpdir(), "werk-webui-"));
const dist = join(scratch, "dist");
const built = Bun.spawnSync([join(root, "node_modules/.bin/vite"), "build", "--config", join(s2, "webui_vite.config.ts")], {
  cwd: s2,
  env: { ...process.env, WERK_HELDOUT_DIST: dist },
  stdout: "pipe",
  stderr: "pipe",
});
check(built.exitCode === 0, `client build failed: ${built.stdout}${built.stderr}`);

const scriptPath = join(scratch, "script.json");
type Step = { event: Record<string, unknown> } | { wait: number };
const line = (event: Record<string, unknown>): Step => ({ event });
const stream = (event: Record<string, unknown>): Step => line({ type: "stream_event", event });
const init: Step = line({ type: "system", subtype: "init", session_id: "webui-session" });
const result: Step = line({ type: "result", subtype: "success", is_error: false, total_cost_usd: 0.25, duration_ms: 1500 });
const start = (id: string): Step[] => [stream({ type: "message_start", message: { id } }), stream({ type: "content_block_start", index: 0, content_block: { type: "text" } })];
const delta = (text: string): Step => stream({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text } });
const done = (id: string, text: string): Step => line({ type: "assistant", message: { id, content: [{ type: "text", text }] } });
/** A whole reply: the text streams in two pieces and the turn ends. */
const reply = (id: string, text: string): Step[] => [init, ...start(id), delta(text.slice(0, Math.ceil(text.length / 2))), delta(text.slice(Math.ceil(text.length / 2))), done(id, text), result];
/** A reply that streams the text and then waits for a long time: the turn is still running. */
const hanging = (id: string, text: string): Step[] => [init, ...start(id), delta(text), { wait: 120000 }];
const play = (...replies: Step[][]) => writeFileSync(scriptPath, JSON.stringify({ roles: { chat: { replies } } }));

let server: ReturnType<typeof Bun.spawn> | undefined;
let url = "";
async function startServer(): Promise<void> {
  // A werk command started a background core in the project: stop it, so that the core with this client build can serve.
  const old = corePid();
  if (old !== undefined) {
    try {
      process.kill(old, "SIGTERM");
    } catch {}
    for (let i = 0; i < 100; i++) {
      try {
        process.kill(old, 0);
      } catch {
        break;
      }
      await Bun.sleep(100);
    }
  }
  try {
    require("node:fs").rmSync(join(work, ".werk", "core.json"), { force: true });
  } catch {}
  const home = mkdtempSync(join(scratch, "home-"));
  const proc = Bun.spawn([process.execPath, join(s2, "webui_core.ts"), work, dist], {
    cwd: work,
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env, HOME: home, PATH: `${fakeBin}:${process.env.PATH}`, WERK_FAKE_SCRIPT: scriptPath },
  });
  server = proc;
  let seen = "";
  url = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`FAIL: no server in 30 s: ${seen}`)), 30000);
    const pump = async (s: ReadableStream<Uint8Array>) => {
      for await (const chunk of s) {
        seen += new TextDecoder().decode(chunk);
        const m = /werk serving .+ at (http:\/\/\S+)/.exec(seen);
        if (m) {
          clearTimeout(timer);
          resolve(m[1] as string);
        }
      }
    };
    void pump(proc.stdout as ReadableStream<Uint8Array>);
    void pump(proc.stderr as ReadableStream<Uint8Array>);
  });
}
function corePid(): number | undefined {
  try {
    const m = /"pid":(\d+)/.exec(readFileSync(join(work, ".werk", "core.json"), "utf8"));
    return m ? Number(m[1]) : undefined;
  } catch {
    return undefined;
  }
}
async function stopServer(): Promise<void> {
  server?.kill("SIGTERM");
  await Promise.race([server?.exited, Bun.sleep(5000)]);
  const pid = corePid();
  if (pid !== undefined) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {}
  }
}

// ---- page helpers --------------------------------------------------------------------------------------------------------------
const rgbOf = (page: Page, css: string) =>
  page.evaluate((c) => {
    const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D;
    ctx.canvas.width = ctx.canvas.height = 1;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, 1, 1);
    ctx.fillStyle = c;
    ctx.fillRect(0, 0, 1, 1);
    const d = ctx.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2]] as number[];
  }, css);
const style = (loc: Locator, prop: string) => loc.evaluate((e, p) => getComputedStyle(e).getPropertyValue(p), prop);
const marker = (page: Page) => page.evaluate(() => Object.assign(window, { noReload: true }));
const kept = (page: Page) => page.evaluate(() => (window as { noReload?: boolean }).noReload === true);
const composer = (page: Page) => page.getByRole("textbox", { name: "Message" });
const send = async (page: Page, message: string) => {
  await composer(page).fill(message);
  await composer(page).press("Enter");
};
const rect = (loc: Locator) => loc.evaluate((e) => {
  const r = e.getBoundingClientRect();
  return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
});
/** Whether the small element sits in a top corner of the box: its top edge and one side edge are near the box's. */
async function inTopCorner(small: Locator, box: Locator, slack = 48, rightOnly = false): Promise<boolean> {
  const s = await rect(small);
  const b = await rect(box);
  const top = s.top - b.top <= slack && s.top >= b.top - 1;
  const right = b.right - s.right <= slack && s.right <= b.right + 1;
  const left = s.left - b.left <= slack && s.left >= b.left - 1;
  return top && (right || (!rightOnly && left));
}
const inTopRight = (small: Locator, box: Locator, slack = 48) => inTopCorner(small, box, slack, true);
const noWarning = async (page: Page) => {
  const w = page.locator('[data-slot="map-warning"]');
  check((await w.count()) === 0 || !(await w.first().isVisible()), `a warning shows: ${await w.first().textContent().catch(() => "")}`);
};

const problems: string[] = [];
/** A check that reports at the end, so that one run shows every part of a step that fails. */
const soft = (cond: unknown, msg: string): void => {
  if (!cond) problems.push(msg);
};
const settle = (): void => {
  if (problems.length > 0) throw new Error(`FAIL: ${problems.length} check(s) failed:\n - ${problems.join("\n - ")}`);
};

let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
let failure: unknown;
try {
  const scenarios = [
    "06_1", "06_2", "06_3", "06_4", "06_5", "21_4", "44_1", "44_2", "44_3", "44_4v", "44_5",
  ];
  check(scenarios.includes(scenario), `unknown scenario ${scenario}`);
  const body = (page: Page, id: string) => page.locator(`[data-hero="${id}"] [data-text="body"]`);

  // ---------------------------------------------------------------------------------------------------------------------------
  if (scenario === "06_1") {
    sh(["add", "docs", "--title", "Docs", "--why", "Docs card.", "--parent", "what", "--body", "A [site](https://example.com) and [run](javascript:alert(1))"]);
    sh(["accept", "docs", "--actor", "you"]);
    await startServer();
    browser = await chromium.launch();
    const page = await browser.newPage();
    page.setDefaultTimeout(10000);
    await page.goto(`${url}/map/docs`);
    const b = body(page, "docs");
    await b.waitFor({ timeout: T });
    const site = b.getByRole("link", { name: "site" });
    check((await site.count()) === 1, "no link named site");
    check((await site.getAttribute("href")) === "https://example.com", `site href is ${await site.getAttribute("href")}`);
    const text = (await b.textContent()) ?? "";
    check(text.includes("[run](javascript:alert(1))"), `the text "[run](javascript:alert(1))" is not written out; body text: ${text}`);
    check((await b.getByRole("link", { name: "run" }).count()) === 0, '"run" is a link');
    check((await b.locator('a[href^="javascript"]').count()) === 0, "a link with a javascript address exists");
    check((await b.locator("a").count()) === 1, `the body has ${await b.locator("a").count()} links, not 1`);
  }

  // ---------------------------------------------------------------------------------------------------------------------------
  if (scenario === "06_2") {
    const long = `const long = "${"word ".repeat(120)}";`;
    const text = ["```TS", "const x: number = 1;", "```", "", "```nonsense", "  const y = 2;", "```", "", "```", long, "```", "", "```", "echo hi"].join("\n");
    sh(["add", "snippets", "--title", "Snippets", "--why", "Snippets card.", "--parent", "what", "--body", text]);
    sh(["accept", "snippets", "--actor", "you"]);
    await startServer();
    browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(10000);
    await page.goto(`${url}/map/snippets`);
    const b = body(page, "snippets");
    await b.waitFor({ timeout: T });
    const boxes = b.locator("pre");
    check((await boxes.count()) === 4, `expected 4 code boxes (pre), found ${await boxes.count()}`);
    // The box of a block: the pre and what is around it that holds the label.
    const boxOf = (pre: Locator) => pre.locator("xpath=ancestor::*[contains(concat(' ',normalize-space(@class),' '),' code-box ')][1]");
    const ts = boxes.filter({ hasText: "const x: number = 1;" });
    check((await ts.count()) === 1, '"const x: number = 1;" is not in a box');
    const tsBox = boxOf(ts);
    check((await tsBox.count()) === 1, "the TS code has no box element around it that holds its label");
    check(((await tsBox.textContent()) ?? "").includes("TS"), 'the label "TS" is not in the box of the TS code');
    const label = tsBox.locator(".code-tag");
    check((await label.count()) === 1 && (await label.textContent()) === "TS", 'the label text is not exactly "TS"');
    // Syntax colour: some token has a colour that differs from the plain text colour of the box.
    const plainColor = await style(ts.locator("code"), "color");
    const tokens = ts.locator('code span[class]');
    const kinds = new Set<string>();
    for (let i = 0; i < (await tokens.count()); i++) kinds.add(await style(tokens.nth(i), "color"));
    soft((await tokens.count()) > 0, "the TS code has no token elements (no syntax highlighting)");
    soft([...kinds].some((c) => c !== plainColor), `no token has a colour that differs from the plain text colour ${plainColor}; token colours: ${[...kinds].join(", ")}`);
    // The label is small and in the corner.
    const labelSize = Number.parseFloat(await style(label, "font-size"));
    const codeSize = Number.parseFloat(await style(ts.locator("code"), "font-size"));
    soft(labelSize < codeSize, `the label is not small: font-size ${labelSize}px against ${codeSize}px of the code`);
    soft(await inTopCorner(label, tsBox), `the label is not in the corner of its box (label ${JSON.stringify(await rect(label))}, box ${JSON.stringify(await rect(tsBox))})`);

    const nonsense = boxes.filter({ hasText: "const y = 2;" });
    soft((await nonsense.count()) === 1, '"const y = 2;" is not in a box');
    const nBox = boxOf(nonsense);
    soft((await nBox.count()) === 1, "the nonsense code has no box element around it");
    soft((await nBox.locator(".code-tag").textContent()) === "nonsense", 'the label of the second box is not "nonsense"');
    soft((await nonsense.locator("code span[class]").count()) === 0, "the code of the unknown tag has syntax colour elements");
    soft((await nonsense.locator("code").textContent()) === "  const y = 2;", `the indentation changed: ${JSON.stringify(await nonsense.locator("code").textContent())}`);
    soft(["pre", "pre-wrap", "break-spaces"].includes(await style(nonsense, "white-space")), `the indentation is not kept on screen: white-space ${await style(nonsense, "white-space")}`);
    soft(await inTopCorner(nBox.locator(".code-tag"), nBox), "the label of the second box is not in the corner");
    soft(Number.parseFloat(await style(nBox.locator(".code-tag"), "font-size")) < codeSize, "the label of the second box is not small");
    // Same kind of box: the same border and background as the first box.
    for (const prop of ["border-top-width", "background-color", "border-top-left-radius"])
      soft((await style(ts, prop)) === (await style(nonsense, prop)), `the two boxes differ in ${prop}: ${await style(ts, prop)} against ${await style(nonsense, prop)}`);

    const echo = boxes.filter({ hasText: "echo hi" });
    soft((await echo.count()) === 1, '"echo hi" is not in a box');
    soft(Number.parseFloat(await style(echo, "border-top-width")) > 0 || (await style(echo, "background-color")) !== "rgba(0, 0, 0, 0)", "the box of echo hi has neither border nor background");

    // A long line scrolls sideways inside its box, and the page does not.
    const lng = boxes.filter({ hasText: "const long" });
    const scrolls = await lng.evaluate((pre) => {
      const box = pre.closest(".code-box") as HTMLElement | null;
      return [pre, box].filter((e): e is HTMLElement => !!e).some((e) => ["auto", "scroll"].includes(getComputedStyle(e).overflowX) && e.scrollWidth > e.clientWidth);
    });
    soft(scrolls, "the long line does not scroll sideways in its box");
    soft(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), "the long line makes the page itself scroll sideways");
    settle();
  }

  // ---------------------------------------------------------------------------------------------------------------------------
  if (scenario === "06_3") {
    real("a-b", "Card a-b", "what");
    real("cache", "Card cache", "what");
    real("what-next", "Card what-next", "what");
    const text = ["See #a-b.", "Also cache alone and what-next.", "Use `a-b` or run `ls a-b`.", "```", "#a-b", "```", "## About #a-b"].join("\n");
    sh(["add", "notes", "--title", "Notes", "--why", "Notes card.", "--parent", "what", "--body", text]);
    sh(["accept", "notes", "--actor", "you"]);
    await startServer();
    browser = await chromium.launch();
    const page = await browser.newPage();
    page.setDefaultTimeout(10000);
    await page.goto(`${url}/map/notes`);
    const b = body(page, "notes");
    await b.waitFor({ timeout: T });
    const links = b.locator("a");
    const list = await links.evaluateAll((all) => all.map((a) => ({ text: a.textContent, href: a.getAttribute("href"), code: !!a.querySelector("code"), inCode: !!a.closest(".code-box, pre, h1, h2, h3") })));
    const sees = b.locator("p").first();
    const first = sees.locator("a").first();
    check((await first.textContent()) === "#a-b", `the first link reads ${JSON.stringify(await first.textContent())}, not "#a-b"`);
    check((await first.getAttribute("href")) === "/map/a-b", `the first link goes to ${await first.getAttribute("href")}`);
    const mono = await style(first.locator("code"), "font-family");
    check(/mono|courier|menlo|consolas/i.test(mono), `the link is not in monospace: ${mono}`);
    const fam = await style(first, "font-family");
    check((await first.locator("code").count()) === 1 || /mono/i.test(fam), "the link has no code element");
    check(((await sees.textContent()) ?? "").includes("See #a-b."), `the sentence does not read "See #a-b.": ${await sees.textContent()}`);
    // The full stop after the link is plain text: it sits outside the link.
    const after = await first.evaluate((a) => a.nextSibling?.textContent?.startsWith(".") ?? false);
    check(after, "the full stop after #a-b is not plain text after the link");
    // "cache" is plain; what-next is a link #what-next.
    check(!list.some((l) => /cache/.test(l.text ?? "")), "the word cache is a link");
    check(list.some((l) => l.text === "#what-next" && l.href === "/map/what-next"), `no link "#what-next" to /map/what-next; links: ${JSON.stringify(list)}`);
    check(((await b.textContent()) ?? "").includes("Also cache alone and #what-next."), `the second line does not read as expected: ${await b.textContent()}`);
    // `a-b` becomes a link and `ls a-b` stays code.
    const refs = list.filter((l) => l.text === "#a-b");
    check(refs.length === 2, `expected 2 links "#a-b" (the sentence and the code span), found ${refs.length}: ${JSON.stringify(list)}`);
    const ls = b.locator("code", { hasText: "ls a-b" });
    check((await ls.count()) === 1, '"ls a-b" is not code');
    check((await ls.evaluate((c) => !c.closest("a"))), '"ls a-b" is inside a link');
    // The fence and the heading hold plain text.
    const fenceCode = b.locator("pre");
    check((await fenceCode.count()) === 1 && ((await fenceCode.textContent()) ?? "").trim() === "#a-b", `the fence does not hold #a-b: ${await fenceCode.textContent()}`);
    check((await fenceCode.locator("a").count()) === 0, "#a-b in the code fence is a link");
    const h = b.locator("h2");
    check((await h.count()) === 1 && ((await h.textContent()) ?? "").trim() === "About #a-b", `the heading is ${await h.textContent()}`);
    check((await h.locator("a").count()) === 0, "#a-b in the heading is a link");
    check(!list.some((l) => l.inCode), "a link sits inside a heading or a code box");
    await first.click();
    await page.locator('[data-hero="a-b"]').waitFor({ timeout: T });
    check(new URL(page.url()).pathname === "/map/a-b", `the address is ${page.url()}`);
  }

  // ---------------------------------------------------------------------------------------------------------------------------
  if (scenario === "06_4") {
    const text = ["3. Install", "", "4. Configure", "", "   Use the default.", "", "5. Run", "", "Done."].join("\n");
    sh(["add", "steps", "--title", "Steps", "--why", "Steps card.", "--parent", "what", "--body", text]);
    sh(["accept", "steps", "--actor", "you"]);
    await startServer();
    browser = await chromium.launch();
    const page = await browser.newPage();
    page.setDefaultTimeout(10000);
    await page.goto(`${url}/map/steps`);
    const b = body(page, "steps");
    await b.waitFor({ timeout: T });
    check((await b.locator("ol").count()) === 1, `expected one list, found ${await b.locator("ol").count()} ordered lists`);
    const ol = b.locator("ol");
    const items = ol.locator("> li");
    check((await items.count()) === 3, `the list has ${await items.count()} items, not 3`);
    // The numbers shown: the start of the list and the order of the items.
    const nums = await ol.evaluate((list) => {
      const start = (list as HTMLOListElement).start;
      return Array.from(list.children).map((_, i) => start + i);
    });
    check(JSON.stringify(nums) === "[3,4,5]", `the numbers are ${JSON.stringify(nums)}, not [3,4,5]`);
    check((await style(ol, "list-style-type")) === "decimal", `the list style is ${await style(ol, "list-style-type")}`);
    const texts = await items.allTextContents();
    check(/^\s*Install/.test(texts[0] ?? "") && /^\s*Configure/.test(texts[1] ?? "") && /^\s*Run/.test(texts[2] ?? ""), `the items read ${JSON.stringify(texts)}`);
    check((texts[1] ?? "").includes("Use the default."), `"Use the default." is not inside item 4: ${JSON.stringify(texts)}`);
    check(!(texts[0] ?? "").includes("Use the default.") && !(texts[2] ?? "").includes("Use the default."), `"Use the default." is in another item: ${JSON.stringify(texts)}`);
    const doneP = b.locator("p", { hasText: /^Done\.$/ });
    check((await doneP.count()) === 1, `"Done." is not a paragraph of its own (paragraphs: ${JSON.stringify(await b.locator("p").allTextContents())})`);
    check(await doneP.evaluate((p) => !p.closest("ol")), '"Done." is inside the list');
    check(await doneP.evaluate((p) => !!p.parentElement?.querySelector("ol") && p.previousElementSibling?.tagName === "OL"), '"Done." does not follow the list');
  }

  // ---------------------------------------------------------------------------------------------------------------------------
  if (scenario === "06_5") {
    real("a-b", "Card a-b", "what");
    play(hanging("m1", "Here is code:\n```ts\nconst a = 1;"));
    await startServer();
    browser = await chromium.launch();
    const page = await browser.newPage();
    page.setDefaultTimeout(10000);
    await page.goto(`${url}/map/what`);
    await send(page, "Look at #a-b and [x](javascript:alert(1))");
    const turn = page.locator("[data-turn]").first();
    const message = turn.locator('[data-role="message"]');
    await message.waitFor({ timeout: T });
    const ref = message.getByRole("link", { name: "#a-b" });
    check((await ref.count()) === 1, `my message has ${await ref.count()} links "#a-b"`);
    check((await ref.getAttribute("href")) === "/map/a-b", `the link goes to ${await ref.getAttribute("href")}`);
    check(/mono|menlo|courier|consolas/i.test(await style(ref.locator("code"), "font-family")), "the link is not in monospace");
    check(((await message.textContent()) ?? "").includes("[x](javascript:alert(1))"), `my message does not show the text "[x](javascript:alert(1))": ${await message.textContent()}`);
    check((await message.getByRole("link", { name: "x" }).count()) === 0 && (await message.locator('a[href^="javascript"]').count()) === 0, "x is a link");
    // The reply streams with an open fence: its code shows in a highlighted box before the reply ends.
    const streaming = turn.locator('[data-part="streaming"]');
    await streaming.waitFor({ timeout: T });
    await streaming.locator("pre").waitFor({ timeout: T });
    check((await turn.locator("[data-turn-end]").count()) === 0, "the reply ended before the check");
    const pre = streaming.locator("pre");
    check(((await pre.textContent()) ?? "").includes("const a = 1;"), `the box holds ${await pre.textContent()}`);
    const tokens = pre.locator("code span[class]");
    soft((await tokens.count()) > 0, "the code of the open fence has no syntax colour elements");
    const plain = await style(pre.locator("code"), "color");
    const colours: string[] = [];
    for (let i = 0; i < (await tokens.count()); i++) colours.push(await style(tokens.nth(i), "color"));
    soft(colours.some((c) => c !== plain), `no token colour differs from the plain colour ${plain}: ${colours.join(", ")}`);
    settle();
    await ref.click();
    await page.locator('[data-hero="a-b"]').waitFor({ timeout: T });
    check(new URL(page.url()).pathname === "/map/a-b", `the address is ${page.url()}`);
  }

  // ---------------------------------------------------------------------------------------------------------------------------
  if (scenario === "21_4") {
    real("shop", "The shop", "what");
    real("kid-one", "Kid one", "shop");
    real("kid-two", "Kid two", "shop");
    play(hanging("m1", "The reply is still running"));
    await startServer();
    browser = await chromium.launch();
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(`${url}/map/shop`);
    await send(page, "Start a long reply");
    const streaming = page.locator('[data-turn] [data-part="streaming"]');
    await streaming.waitFor({ timeout: T });
    const running = async (when: string) => {
      check((await page.locator("[data-turn-state]").getAttribute("data-turn-state")) === "running", `${when}: the chat is not running`);
      check((await streaming.count()) === 1 && ((await streaming.textContent()) ?? "").includes("still running"), `${when}: the stream is not on screen`);
    };
    await running("before the click");
    await marker(page);
    await page.locator('[data-tile="kid-one"]').click();
    await page.locator('[data-hero="kid-one"]').waitFor({ timeout: T });
    check(page.url() === `${url}/map/kid-one`, `after the click the address is ${page.url()}`);
    check(await kept(page), "the click loaded a new page");
    await running("after the click");
    await page.goBack();
    await page.locator('[data-hero="shop"]').waitFor({ timeout: T });
    check(page.url() === `${url}/map/shop`, `after Back the address is ${page.url()}`);
    check(await kept(page), "Back loaded a new page");
    await running("after Back");
    const [opened] = await Promise.all([context.waitForEvent("page"), page.locator('[data-tile="kid-two"]').click({ modifiers: ["ControlOrMeta"] })]);
    await opened.waitForLoadState();
    check(opened.url() === `${url}/map/kid-two`, `the new tab shows ${opened.url()}`);
    check(page.url() === `${url}/map/shop`, `the current page changed to ${page.url()}`);
    check(await kept(page), "the current page was loaded again");
    await running("after the command-click");
  }

  // ---------------------------------------------------------------------------------------------------------------------------
  if (scenario === "44_1") {
    real("checkout", "Checkout", "what");
    sh(["add", "retry-failed-payments", "--title", "Retry failed payments", "--why", "A failed payment is tried again.", "--parent", "checkout"]);
    await startServer();
    browser = await chromium.launch();
    const page = await browser.newPage();
    page.setDefaultTimeout(10000);
    await page.goto(`${url}/map/checkout`);
    const tile = page.locator('[data-tile="retry-failed-payments"]');
    await tile.waitFor({ timeout: T });
    check((await tile.getAttribute("data-ghost")) !== null, "the card is not drawn as a ghost");
    const ok = page.locator('[data-accept="retry-failed-payments"]');
    check((await ok.count()) === 1 && ((await ok.textContent()) ?? "").includes("✓"), "the ghost has no ✓");
    check(await inTopRight(ok, tile, 60), `the ✓ is not in the top right of the ghost (✓ ${JSON.stringify(await rect(ok))}, tile ${JSON.stringify(await rect(tile))})`);
    check((await tile.locator("[data-remove-open]").count()) === 0 && (await page.locator('[data-remove-open="retry-failed-payments"]').count()) === 0, "the ghost shows a ✕");
    await ok.click();
    await page.waitForFunction(() => !document.querySelector('[data-tile="retry-failed-payments"][data-ghost]'), null, { timeout: T });
    check((await tile.getAttribute("data-ghost")) === null, "the card is still a ghost");
    check((await page.locator('[data-accept="retry-failed-payments"]').count()) === 0, "a ✓ still shows");
    check((await tile.locator('[data-tag="proposed"]').count()) === 0, 'the badge "proposed" still shows');
    check(((await tile.textContent()) ?? "").includes("Retry failed payments"), "the tile lost its title");
    await noWarning(page);
    // The card is real under Checkout: its own page opens, and its hero has a ✕ in the corner.
    await tile.click();
    const hero = page.locator('[data-hero="retry-failed-payments"]');
    await hero.waitFor({ timeout: T });
    const x = hero.locator("[data-remove-open]");
    check((await x.count()) === 1 && ((await x.textContent()) ?? "").includes("✕"), "the hero has no ✕");
    check(await inTopRight(x, hero, 60), "the ✕ is not in the corner of the hero");
    check((await hero.locator("[data-accept]").count()) === 0 && (await hero.locator('[data-tag="proposed"]').count()) === 0, "the hero still shows ✓ or proposed");
    await noWarning(page);
    check(sh(["show", "retry-failed-payments"]).includes("parent: #checkout"), "the map does not hold the card under checkout");
  }

  // ---------------------------------------------------------------------------------------------------------------------------
  if (scenario === "44_2") {
    real("pricing", "Pricing", "what");
    real("billing-rules", "Billing rules", "pricing");
    for (const k of ["rule-one", "rule-two", "rule-three"]) real(k, `Child ${k}`, "billing-rules");
    await startServer();
    browser = await chromium.launch();
    const page = await browser.newPage();
    page.setDefaultTimeout(10000);
    await page.goto(`${url}/map/billing-rules`);
    const hero = page.locator('[data-hero="billing-rules"]');
    await hero.waitFor({ timeout: T });
    await hero.locator("[data-remove-open]").click();
    const confirm = hero.locator('[data-confirm="remove"]');
    check(await confirm.isVisible(), "no confirmation shows inside the card");
    const buttons = confirm.getByRole("button");
    check((await buttons.count()) === 3, `the confirmation has ${await buttons.count()} answers, not 3: ${JSON.stringify(await buttons.allTextContents())}`);
    const all = await buttons.allTextContents();
    check(all.some((t) => /whole subtree/i.test(t) && /\b4 cards\b/.test(t)), `no answer removes the whole subtree and shows its count of 4 cards: ${JSON.stringify(all)}`);
    check(all.some((t) => /only it/i.test(t) && /\b3 children\b/.test(t) && /pricing/i.test(t)), `no answer removes only the card, moves its 3 children, and names Pricing: ${JSON.stringify(all)}`);
    check(all.some((t) => /cancel/i.test(t)), "no answer cancels");
    await confirm.locator('[data-remove-do="reparent"]').click();
    await page.getByText("Removed from the map").waitFor({ timeout: T });
    await page.goto(`${url}/map/pricing`);
    await page.locator('[data-hero="pricing"]').waitFor({ timeout: T });
    check((await page.locator('[data-tile="billing-rules"]').count()) === 0, '"Billing rules" is still a tile under Pricing');
    for (const k of ["rule-one", "rule-two", "rule-three"]) check((await page.locator(`[data-section="subcards"] [data-tile="${k}"]`).count()) === 1, `${k} does not show directly under Pricing`);
    check((await page.request.get(`${url}/map/billing-rules`)).status() === 404 || /removed/i.test(await (await page.request.get(`${url}/map/billing-rules`)).text()), "the card address still opens the card");
    check(!sh(["show", "rule-one"]).includes("parent: #billing-rules"), "the child still has Billing rules as parent");
    check(sh(["show", "rule-one"]).includes("parent: #pricing"), "the child has no Pricing parent");
  }

  // ---------------------------------------------------------------------------------------------------------------------------
  if (scenario === "44_3") {
    const OLD = ["The first old paragraph says one thing.", "The second old paragraph says another thing.", "The third old paragraph says a last thing."];
    const NEW = ["Completely different opening text now stands here.", "An unrelated sentence entirely follows after it.", "And a fresh closing remark ends the whole body."];
    const id = "plan-writers-list-decisions";
    sh(["add", id, "--title", "Plan writers list decisions", "--why", "Same reason.", "--parent", "what", "--body", OLD.join("\n\n")]);
    sh(["accept", id, "--actor", "you"]);
    sh(["propose", id, "--ops", JSON.stringify(OLD.map((old, i) => ({ tag: "elaborated", old, new: NEW[i] })))]);
    await startServer();
    browser = await chromium.launch();
    const page = await browser.newPage();
    page.setDefaultTimeout(10000);
    await page.goto(`${url}/map/${id}`);
    const hero = page.locator(`[data-hero="${id}"]`);
    await hero.waitFor({ timeout: T });
    const sw = hero.locator('[data-switch="reading"]');
    check(JSON.stringify(await sw.getByRole("button").allTextContents()) === '["Before","Changes","After"]', `the switch has ${JSON.stringify(await sw.getByRole("button").allTextContents())}`);
    const pressed = async () => sw.locator('[aria-pressed="true"]').allTextContents();
    check(JSON.stringify(await pressed()) === '["After"]', `the card is on ${JSON.stringify(await pressed())}, not After`);
    const after = hero.locator('[data-reading-panel="after"]');
    check(await after.isVisible(), "the After panel is not visible");
    const blocks = after.locator('[data-block="after"]');
    check((await blocks.count()) === 3, `After shows ${await blocks.count()} paragraphs`);
    check(JSON.stringify((await blocks.allTextContents()).map((t) => t.trim())) === JSON.stringify(NEW), `After reads ${JSON.stringify(await blocks.allTextContents())}`);
    for (let i = 0; i < 3; i++) check((await blocks.nth(i).getAttribute("data-bar")) !== null && Number.parseFloat(await style(blocks.nth(i), "border-left-width")) > 0, `paragraph ${i + 1} has no bar beside it`);
    check((await after.locator("ins, del").count()) === 0, "After shows marks, not plain text");
    await hero.getByRole("button", { name: "Changes" }).click();
    const changes = hero.locator('[data-reading-panel="changes"]');
    check(await changes.isVisible(), "the Changes panel is not visible");
    const del = changes.locator("del").first();
    const ins = changes.locator("ins").first();
    check((await del.count()) === 1 && (await ins.count()) === 1, "Changes shows no struck old text or marked new text");
    check(/line-through/.test(await style(del, "text-decoration-line")), "the old text is not struck");
    const [r, g, b] = await rgbOf(page, await style(ins, "background-color"));
    check((b ?? 0) > (r ?? 0) + 15 && (b ?? 0) >= (g ?? 0), `the new text is not marked in blue: rgb(${r},${g},${b})`);
    await hero.getByRole("button", { name: "Before" }).click();
    const before = hero.locator('[data-reading-panel="before"]');
    check(await before.isVisible(), "the Before panel is not visible");
    const bodyText = (await before.locator('[data-text="body"] p').allTextContents()).map((t) => t.trim());
    check(JSON.stringify(bodyText) === JSON.stringify(OLD), `Before reads ${JSON.stringify(bodyText)}`);
    check(JSON.stringify(await pressed()) === '["Before"]', "the switch does not show Before");
    await page.reload();
    await hero.waitFor({ timeout: T });
    check(JSON.stringify(await pressed()) === '["Before"]', `after the reload the card is on ${JSON.stringify(await pressed())}, not Before`);
    check(await hero.locator('[data-reading-panel="before"]').isVisible(), "after the reload the Before panel is not visible");
  }

  // ---------------------------------------------------------------------------------------------------------------------------
  if (scenario === "44_4v") {
    // The decide check cannot be failed on a kill criterion by any write the product allows: a decided card always has one.
    // This variant uses the refusal that a decided card can reach: a pending change of who decides that leaves no option.
    const id = "ticket-board-view";
    real(id, "A ticket board is a view beside the map", "how");
    sh(["edit", id, "--who", "me"]);
    sh(["kill", id, "--form", "revisit"]);
    sh(["status", id, "decided"]);
    sh(["propose", id, "--who", "you"]);
    play(reply("m1", "Which option applies?"));
    await startServer();
    browser = await chromium.launch();
    const page = await browser.newPage();
    page.setDefaultTimeout(10000);
    await page.goto(`${url}/map/${id}`);
    const hero = page.locator(`[data-hero="${id}"]`);
    await hero.waitFor({ timeout: T });
    await hero.locator("[data-accept]").click();
    const message = page.locator('[data-turn] [data-role="message"]').first();
    await message.waitFor({ timeout: T });
    const text = (await message.textContent()) ?? "";
    check(text.includes(`#${id}`) && text.includes("cannot be decided"), `the chat message is ${JSON.stringify(text)}`);
    await noWarning(page);
    check((await hero.locator("[data-accept]").count()) === 1 && (await hero.getAttribute("data-pending")) === "words", "the pending edit is gone");
    console.log(`variant message: ${text}`);
  }

  // ---------------------------------------------------------------------------------------------------------------------------
  if (scenario === "44_5") {
    real("p", "The parent", "what");
    for (const k of ["x", "y", "z"]) {
      real(k, `Card ${k}`, "p");
      sh(["propose", k, "--why", `A new reason for ${k}.`]);
    }
    play(reply("m1", "Both are ready.\nNext: accept #x and #y."), reply("m2", "Thanks, going on."));
    await startServer();
    browser = await chromium.launch();
    const page = await browser.newPage();
    page.setDefaultTimeout(10000);
    await page.goto(`${url}/map/p`);
    await send(page, "Which cards are ready?");
    await page.locator("[data-turn-end]").waitFor({ timeout: T });
    check(((await page.locator("[data-turn]").first().textContent()) ?? "").includes("Next: accept #x and #y."), "the reply does not end with the Next line");
    const turns = page.locator("[data-turn]");
    // A card with a pending edit has its ✓ on its own page: a tile opens it with no page load, and Back returns to the parent.
    const accept = async (k: string) => {
      await page.locator(`[data-tile="${k}"]`).click();
      const ok = page.locator(`[data-hero="${k}"] [data-accept="${k}"]`);
      await ok.waitFor({ timeout: T });
      await ok.click();
      await page.waitForFunction((id) => !document.querySelector(`[data-hero="${id}"] [data-accept]`), k, { timeout: T });
      await page.goBack();
      await page.locator('[data-hero="p"]').waitFor({ timeout: T });
    };
    await accept("x");
    await Bun.sleep(2000);
    check((await turns.count()) === 1, `after ✓ on #x the chat has ${await turns.count()} turns, not 1`);
    await accept("y");
    const second = turns.nth(1);
    await second.locator('[data-role="message"]').waitFor({ timeout: T });
    check(((await second.locator('[data-role="message"]').textContent()) ?? "").trim() === "accepted #x, #y", `the message is ${JSON.stringify(await second.locator('[data-role="message"]').textContent())}`);
    // The log of the chat records that the map sent it.
    const find = (dir: string): string[] =>
      readdirSync(dir).flatMap((n) => {
        const p = join(dir, n);
        return statSync(p).isDirectory() ? find(p) : [p];
      });
    const logs = find(join(work, ".werk")).filter((f) => f.endsWith(".jsonl") && readFileSync(f, "utf8").includes("accepted #x, #y"));
    check(logs.length > 0, "no chat log holds the message");
    check(logs.some((f) => readFileSync(f, "utf8").includes("[sent by the map]")), `the chat log does not record that the map sent the message: ${logs.join(", ")}`);
    await second.getByText("Thanks, going on.").waitFor({ timeout: T });
    await accept("z");
    await Bun.sleep(2000);
    check((await turns.count()) === 2, `after ✓ on #z the chat has ${await turns.count()} turns, not 2`);
  }
  console.log("PASS");
} catch (error) {
  failure = error;
} finally {
  await browser?.close().catch(() => {});
  await stopServer();
}
if (failure) {
  console.log(String((failure as Error).message ?? failure));
  process.exit(1);
}
process.exit(0);
