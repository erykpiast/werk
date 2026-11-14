// v0/51 steps: the theme, the pane width and the principles of fit, in a real browser on a copy of the base project.
import { join } from "node:path";
import { chromium, type Page } from "@playwright/test";
import { check, fakeEnv, run, scratch, startServer, werkRun, work, writeScript, type Server } from "./h_common";

const scenario = process.argv[2] as string;
const ok = (...args: string[]): string => {
  const r = werkRun(undefined, work, ...args);
  if (r.code !== 0) throw new Error(`FAIL: werk ${args.join(" ")} exit ${r.code}: ${r.out}${r.err}`);
  return r.out;
};

// The longest titles, ids, reasons and bodies.
const LONG_ID = (n: number) => `long-card-id-number-${n}-that-is-far-longer-than-a-person-would-type-in-a-chat`;
const LONG_TITLE = (n: number) =>
  `A very long card title for level ${n} that keeps going well past any box a designer drew for it`;
const LONG_WHY =
  "This reason is long on purpose: it runs over many lines so that a narrow pane has to wrap it, and it names a card by its whole id so that a long token has to fit as well.";
const LONG_BODY = `${LONG_WHY} ${LONG_WHY}\n\nA second block of the body, with a link https://example.com/a/very/long/address/that/goes/on/and/on/and-on and more words after it.`;
function longProject() {
  let parent = "what";
  for (let n = 1; n <= 4; n++) {
    ok("add", LONG_ID(n), "--title", LONG_TITLE(n), "--why", LONG_WHY, "--body", LONG_BODY, "--parent", parent);
    ok("accept", LONG_ID(n), "--actor", "you");
    parent = LONG_ID(n);
  }
}

const dir = scratch("werk-h51-");
const script = join(dir, "script.json");
let server: Server | undefined;
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
const view = { width: 1400, height: 900 };

async function start(agent: unknown = {}) {
  writeScript(script, agent);
  server = await startServer(fakeEnv(script));
  browser ??= await chromium.launch();
  const page = await browser.newPage({ viewport: view });
  return page;
}

const width = (page: Page, pane: "left" | "right") =>
  page.evaluate((name) => (document.querySelector(`[data-pane="${name}"]`) as HTMLElement).offsetWidth, pane);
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

/** One line per element whose content is wider or taller than its box, except boxes that truncate with a title or scroll. */
function textFit(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const name = (el: Element) => {
      const part = el.getAttribute("data-part") ?? el.getAttribute("data-row");
      const text = (el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 40);
      return `<${el.tagName.toLowerCase()}${part ? ` data-part=${part}` : ""}> "${text}"`;
    };
    const found: string[] = [];
    for (const el of Array.from(document.querySelectorAll("body *"))) {
      if (!(el instanceof HTMLElement)) continue;
      const style = getComputedStyle(el);
      if (style.display === "none" || style.display === "inline" || style.visibility === "hidden") continue;
      if (el.offsetWidth === 0 || el.closest("[aria-hidden='true']")) continue;
      const scrolls = ["auto", "scroll"];
      if (el.scrollWidth > el.clientWidth + 1) {
        const truncates = style.textOverflow === "ellipsis" && style.whiteSpace === "nowrap";
        if (truncates) {
          if (!el.getAttribute("title")) found.push(`${name(el)} truncates and has no title`);
        } else if (!scrolls.includes(style.overflowX)) found.push(`${name(el)} content is wider than its box`);
      }
      if (el.scrollHeight > el.clientHeight + 1 && !scrolls.includes(style.overflowY)) {
        found.push(`${name(el)} content is taller than its box`);
      }
    }
    return found;
  });
}
const CONTROL = "button, a[href], input, select, textarea, [role=button], [role=combobox], [role=tab], [role=link]";
/** One line per control whose box leaves its pane, or whose centre another box covers. */
function controls(page: Page): Promise<string[]> {
  return page.evaluate((selector) => {
    const name = (el: Element) => {
      const label = el.getAttribute("aria-label") ?? el.getAttribute("data-part") ?? "";
      return `<${el.tagName.toLowerCase()}${label ? ` ${label}` : ""}> "${(el.textContent ?? "").trim().slice(0, 30)}"`;
    };
    const found: string[] = [];
    for (const el of Array.from(document.querySelectorAll(selector))) {
      const box = el.getBoundingClientRect();
      if (box.width === 0 || box.height === 0 || getComputedStyle(el).visibility === "hidden") continue;
      if (el.closest("[aria-hidden='true']")) continue;
      const pane = el.closest("[data-pane]")?.getBoundingClientRect();
      if (pane && (box.left < pane.left - 0.5 || box.right > pane.right + 0.5)) found.push(`${name(el)} leaves its pane`);
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue;
      const top = document.elementFromPoint(x, y);
      if (!top || !(top === el || el.contains(top) || top.contains(el))) {
        found.push(`${name(el)} is covered by ${top ? name(top) : "nothing"}`);
      }
    }
    return found;
  }, CONTROL);
}
async function principles(page: Page, what: string) {
  const text = await textFit(page);
  check(text.length === 0, `${what}: text spills: ${JSON.stringify(text)}`);
  const ctl = await controls(page);
  check(ctl.length === 0, `${what}: controls: ${JSON.stringify(ctl)}`);
}
const background = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const textColour = (page: Page) => page.evaluate(() => getComputedStyle(document.body).color);

await run(
  async () => {
    if (scenario === "51.1") {
      longProject();
      const page = await start();
      await page.emulateMedia({ colorScheme: "light" });
      await page.goto(`${server?.base}/map`);
      await page.locator('[data-view="home"]').waitFor({ timeout: 15000 });
      await drag(page, 2000);
      check((await width(page, "right")) === 320, `chat width: ${await width(page, "right")}`);
      const visit = async (scheme: "light" | "dark") => {
        await page.emulateMedia({ colorScheme: scheme });
        await page.goto(`${server?.base}/map`);
        await page.locator('[data-view="home"]').waitFor({ timeout: 15000 });
        check((await width(page, "right")) === 320, `chat width after load: ${await width(page, "right")}`);
        await principles(page, `home, ${scheme}`);
        for (const n of [1, 4]) {
          await page.goto(`${server?.base}/map/${LONG_ID(n)}`);
          await page.locator(`[data-view="card"][data-card="${LONG_ID(n)}"]`).waitFor({ timeout: 15000 });
          await principles(page, `card ${n}, ${scheme}`);
          // the header: scope, counts and search, with a long search typed into it
          const search = page.getByRole("combobox", { name: "Search the map" }).or(page.locator('[data-part="search"] input')).first();
          await search.fill("A very long card title for level");
          await principles(page, `header search of card ${n}, ${scheme}`);
          await search.fill("");
        }
      };
      await visit("light");
      await visit("dark");
    } else if (scenario === "51.2") {
      longProject();
      const long = LONG_TITLE(2);
      const sid = { session_id: "s51" };
      const stream = (event: unknown) => ({ event: { type: "stream_event", ...sid, event } });
      const states: { name: string; roles: unknown; settle: (page: Page) => Promise<void> }[] = [
        {
          name: "a running turn",
          roles: {
            chat: {
              replies: [[
                stream({ type: "message_start", message: { id: "m1", usage: { output_tokens: 7 } } }),
                stream({ type: "content_block_start", index: 0, content_block: { type: "text" } }),
                stream({ type: "content_block_delta", index: 0, delta: { text: `Working on ${long} ${LONG_ID(3)}` } }),
                { run: { command: "sleep 20" } },
              ]],
            },
          },
          settle: async (page) => {
            await page.locator('[data-part="state"]').waitFor({ timeout: 15000 });
            await page.locator('[data-part="pulse"]').waitFor({ timeout: 15000 });
          },
        },
        {
          name: "an open question",
          roles: {
            chat: {
              replies: [[
                {
                  ask: {
                    id: "q51",
                    tool: "AskUserQuestion",
                    input: {
                      questions: [
                        {
                          question: `Which of these should ${long} use for ${LONG_ID(4)}?`,
                          header: "Store",
                          multiSelect: false,
                          options: [
                            { label: `A long option label for ${LONG_ID(1)}`, description: LONG_WHY },
                            { label: "Database", description: "A server" },
                          ],
                        },
                      ],
                    },
                  },
                },
              ]],
            },
          },
          settle: async (page) => {
            await page.locator('[data-part="ask-form"]').waitFor({ timeout: 15000 });
          },
        },
        {
          name: "a dead agent",
          roles: { chat: { replies: [[{ crash: true }]] } },
          settle: async (page) => {
            await page.locator('[data-part="dead-error"], [data-part="exit"]').first().waitFor({ timeout: 15000 });
          },
        },
      ];
      for (const state of states) {
        const page = await start(state.roles);
        await page.goto(`${server?.base}/map/${LONG_ID(2)}`);
        await page.locator(`[data-view="card"][data-card="${LONG_ID(2)}"]`).waitFor({ timeout: 15000 });
        await drag(page, -2000);
        check((await width(page, "left")) === 480, `left width: ${await width(page, "left")}`);
        const composer = page.getByRole("textbox", { name: "Message" });
        await composer.fill(`Look at ${long} and ${LONG_ID(3)}`);
        await composer.press("Enter");
        await state.settle(page);
        for (const scheme of ["light", "dark"] as const) {
          await page.emulateMedia({ colorScheme: scheme });
          check((await page.getByRole("combobox", { name: "Effort" }).count()) >= 1, `${state.name}: no effort selector`);
          await principles(page, `${state.name}, ${scheme}`);
        }
        await page.close();
        await server?.stop();
        server = undefined;
      }
    } else if (scenario === "51.3") {
      const page = await start();
      await page.emulateMedia({ colorScheme: "light" });
      await page.goto(`${server?.base}/map`);
      const composer = page.getByRole("textbox", { name: "Message" });
      await composer.waitFor({ timeout: 15000 });
      await composer.fill("a draft that must stay");
      await page.evaluate(() => {
        (window as unknown as { marker: string }).marker = "same-document";
      });
      const bg = await background(page);
      const fg = await textColour(page);
      await page.emulateMedia({ colorScheme: "dark" });
      await page.waitForFunction((was) => getComputedStyle(document.body).backgroundColor !== was, bg, { timeout: 3000 });
      check((await background(page)) !== bg, "the background did not change");
      check((await textColour(page)) !== fg, `the text colour did not change: ${fg} -> ${await textColour(page)}`);
      check((await composer.inputValue()) === "a draft that must stay", `composer: ${await composer.inputValue()}`);
      check((await page.evaluate(() => (window as unknown as { marker?: string }).marker)) === "same-document", "the page reloaded");
      const toggles = await page.evaluate(() =>
        Array.from(document.querySelectorAll("button, [role=switch], [role=button], [role=checkbox], [role=tab], input[type=checkbox], [data-part*=theme i], [aria-label*=theme i]"))
          .map((e) => `${e.tagName} ${e.getAttribute("aria-label") ?? ""} ${(e.textContent ?? "").trim()}`)
          .filter((t) => /theme|dark|light|colou?r scheme|appearance/i.test(t)),
      );
      check(toggles.length === 0, `a theme toggle: ${JSON.stringify(toggles)}`);
    } else if (scenario === "51.4") {
      const page = await start();
      await page.goto(`${server?.base}/map`);
      await page.locator('[data-pane="right"]').waitFor({ timeout: 15000 });
      await page.evaluate(() => localStorage.removeItem("werk.chat-width"));
      await page.reload();
      await page.locator('[data-pane="right"]').waitFor({ timeout: 15000 });
      await drag(page, 2000);
      check((await width(page, "right")) === 320, `chat width at the far right: ${await width(page, "right")}`);
      await drag(page, -2000);
      check((await width(page, "left")) === 480, `left width at the far left: ${await width(page, "left")}`);
      await page.evaluate(() => localStorage.removeItem("werk.chat-width"));
      await page.reload();
      await page.locator('[data-pane="right"]').waitFor({ timeout: 15000 });
      const before = await width(page, "right");
      await drag(page, -200);
      check((await width(page, "right")) === before + 200, `after the drag: ${await width(page, "right")} from ${before}`);
      await page.reload();
      await page.locator('[data-pane="right"]').waitFor({ timeout: 15000 });
      check((await width(page, "right")) === before + 200, `after the reload: ${await width(page, "right")}, wanted ${before + 200}`);
    } else throw new Error(`unknown scenario ${scenario}`);
  },
  async () => {
    await browser?.close();
    await server?.stop();
  },
);
