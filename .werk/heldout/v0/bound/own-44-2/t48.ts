// v0/48 browser steps: a real server on a copy of the base project, the checkout's fake agent, Playwright.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Locator, type Page } from "@playwright/test";
import {
  check,
  fakeEnv,
  type Rec,
  records,
  run,
  type Server,
  scratch,
  startServer,
  until,
  werkRun,
  work,
  writeScript,
} from "./b_common";

const scenario = process.argv[2] as string;
const dir = scratch("werk-t48-");
const script = join(dir, "script.json");
const T = 10000;
// T48_DIAG=1 is for a look only: it skips the checks that fail on a missing capability. No command sets it.
const DIAG = process.env.T48_DIAG === "1";
const ok = (...args: string[]): string => {
  const r = werkRun(undefined, work, ...args);
  if (r.code !== 0)
    throw new Error(`FAIL: werk ${args.join(" ")} exit ${r.code}: ${r.out}${r.err}`);
  return r.out;
};

const sid = "sess-48";
const se = (event: unknown) => ({ event: { type: "stream_event", session_id: sid, event } });
const assistant = (id: string, content: unknown[]) => ({
  event: { type: "assistant", session_id: sid, message: { id, content } },
});
const done = () => ({
  event: {
    type: "result",
    session_id: sid,
    is_error: false,
    duration_ms: 1500,
    total_cost_usd: 0.02,
  },
});
/** A turn that starts a tool and never ends. */
const running = (tokens = 7, extra: unknown[] = []) => [
  se({ type: "message_start", message: { id: "m-run", usage: { output_tokens: tokens } } }),
  se({
    type: "content_block_start",
    index: 0,
    content_block: { type: "tool_use", id: "tu1", name: "Bash" },
  }),
  ...extra,
];
const endTurn = [done()];

const browser = await chromium.launch();
let server: Server | undefined;

async function open(replies: unknown[][], viewport = { width: 1400, height: 800 }) {
  writeScript(script, { chat: { replies } });
  server = await startServer(fakeEnv(script));
  const page = await browser.newPage({ viewport });
  await page.goto(`${server.base}/map`);
  await page.getByRole("textbox", { name: "Message" }).waitFor({ timeout: T });
  return page;
}
async function send(page: Page, text: string) {
  const composer = page.getByRole("textbox", { name: "Message" });
  await composer.fill(text);
  await composer.press("Enter");
}
const launches = (): Rec[] => records(script).filter((r) => r.type === "launch");
const state = (page: Page) => page.locator('[data-part="state"]');
const pulse = (page: Page) => page.locator('[data-part="pulse"]');
const mode = (page: Page) => pulse(page).getAttribute("data-mode");
async function expectMode(page: Page, want: string, what: string) {
  await until(
    async () => (await mode(page)) === want,
    `${what}: data-mode ${want} (is ${await mode(page)})`,
    4000,
  );
}
async function stopIcons(page: Page) {
  return page.locator('[data-part="stop-icon"]').count();
}
async function drag(page: Page, dx: number) {
  if (DIAG && (await page.locator('[data-part="pane-handle"]').count()) === 0) {
    await page.locator('[data-pane="right"]').evaluate((el) => {
      el.style.width = "320px";
      el.style.flexShrink = "0";
    });
    return;
  }
  const box = await page.locator('[data-part="pane-handle"]').boundingBox();
  if (!box) throw new Error("FAIL: no pane handle");
  const x = box.x + box.width / 2;
  const y = box.y + 200;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y, { steps: 8 });
  await page.mouse.up();
}
const paneWidth = (page: Page) =>
  page.evaluate(() => (document.querySelector('[data-pane="right"]') as HTMLElement).offsetWidth);
function chatLog(): string {
  const walk = (d: string): string[] =>
    readdirSync(d, { withFileTypes: true }).flatMap((e) =>
      e.name === "node_modules" || e.name === ".git"
        ? []
        : e.isDirectory()
          ? walk(join(d, e.name))
          : [join(d, e.name)],
    );
  const f = walk(work).find((p) => /[\\/]chat[\\/]chat\.jsonl$/.test(p));
  return f && existsSync(f) ? readFileSync(f, "utf8") : "";
}

await run(
  async () => {
    if (scenario === "48.1") {
      const page = await open([running(), endTurn]);
      check(
        (await page.getByRole("button", { name: /interrupt/i }).count()) === 0,
        "the header row shows an interrupt button",
      );
      check((await page.locator('[data-row="chat-header"]').count()) === 1, "no chat header row");
      await send(page, "go on");
      await until(
        async () => /running a tool/.test((await state(page).textContent()) ?? ""),
        "the state to read running a tool",
      );
      await expectMode(page, "pulse", "running");
      check(
        await pulse(page).evaluate((el) => el.classList.contains("animate-pulse")),
        "the dot does not pulse",
      );
      check(
        (await page.getByRole("button", { name: /interrupt/i }).count()) === 0,
        "an interrupt button shows while running",
      );
      await pulse(page).hover();
      await expectMode(page, "stop", "hover on the dot");
      check((await stopIcons(page)) === 1, "no stop icon on the dot under the pointer");
      await page.mouse.move(0, 0);
      if (!DIAG) {
        await expectMode(page, "pulse", "pointer away");
        check((await stopIcons(page)) === 0, "the stop icon stays after the pointer left");
      }
      await state(page).hover();
      await expectMode(page, "stop", "hover on the state text");
      check((await stopIcons(page)) === 1, "no stop icon under the pointer on the state text");
      await page.mouse.move(0, 0);
      if (!DIAG) await expectMode(page, "pulse", "pointer away again");
      await pulse(page).hover();
      await expectMode(page, "stop", "hover on the dot again");
      await pulse(page).click();
      await until(
        async () => ((await state(page).textContent()) ?? "").trim() === "idle",
        "the state to read idle",
      );
      await expectMode(page, "still", "idle");
      check(
        !(await pulse(page).evaluate((el) => el.classList.contains("animate-pulse"))),
        "the dot still pulses when idle",
      );
      await pulse(page).hover();
      await Bun.sleep(300);
      check(
        (await mode(page)) === "still",
        `hover on the still dot changed data-mode to ${await mode(page)}`,
      );
      check((await stopIcons(page)) === 0, "the still dot shows a stop icon");
      check(
        ((await state(page).textContent()) ?? "").trim() === "idle",
        "hover on the still dot changed the state",
      );
    } else if (scenario === "48.2") {
      const page = await open([running(), endTurn]);
      await send(page, "go on");
      await until(
        async () => /running a tool/.test((await state(page).textContent()) ?? ""),
        "the state to read running a tool",
      );
      await page.mouse.move(0, 0);
      await expectMode(page, "pulse", "running, no pointer");
      let focused = false;
      for (let i = 0; i < 60 && !focused; i++) {
        await page.keyboard.press("Tab");
        focused = await page.evaluate(
          () =>
            (document.activeElement as HTMLElement | null)?.getAttribute("data-part") === "pulse",
        );
      }
      check(focused, "Tab never reached the dot");
      await expectMode(page, "stop", "focus on the dot");
      check((await stopIcons(page)) === 1, "no stop icon on the focused dot");
      await page.keyboard.press("Enter");
      await until(
        async () => ((await state(page).textContent()) ?? "").trim() === "idle",
        "the state to read idle",
      );
    } else if (scenario === "48.3") {
      const longTokens = 987654321987654;
      const ask = {
        ask: {
          id: "q48",
          tool: "Bash",
          input: { command: "curl example.com/a/very/long/path/that/keeps/going" },
          reason: "A network call",
        },
      };
      const page = await open([running(longTokens, [ask]), endTurn]);
      await drag(page, 3000);
      check((await paneWidth(page)) === 320, `chat pane width ${await paneWidth(page)}`);
      await send(page, "go on");
      await page.locator('[data-part="ask-bar"]').waitFor({ timeout: T });
      await until(
        async () => /running a tool/.test((await state(page).textContent()) ?? ""),
        "the state to read running a tool",
      );
      const tips = async (scheme: string, iconsOnly: boolean) => {
        for (const part of ["effort", "model"]) {
          const t = page.locator(`[data-part="${part}"]`);
          const shown = await t.evaluate((el) =>
            [...el.querySelectorAll("span")]
              .filter(
                (sp) =>
                  sp.textContent !== "▾" &&
                  getComputedStyle(sp).display !== "none" &&
                  sp.getBoundingClientRect().width > 0,
              )
              .map((sp) => ({ text: sp.textContent, aria: sp.getAttribute("aria-hidden") })),
          );
          check(
            shown.length === 1 && shown[0]?.aria === "true",
            `${scheme}: the ${part} selector does not show an icon: ${JSON.stringify(shown)}`,
          );
          if (iconsOnly) continue;
          const tb = await t.boundingBox();
          check(tb !== null, `${scheme}: no box for the ${part} selector`);
          if (tb) await page.mouse.move(tb.x + tb.width / 2, tb.y + tb.height / 2, { steps: 4 });
          await page
            .getByRole("tooltip")
            .first()
            .waitFor({ timeout: 3000 })
            .catch(async () => {
              throw new Error(`FAIL: ${scheme}: no tooltip on the ${part} selector (disabled: ${await t.isDisabled()})`);
            });
          const tip = (await page.getByRole("tooltip").first().textContent()) ?? "";
          check(new RegExp(part, "i").test(tip), `${scheme}: tooltip of ${part}: ${tip}`);
          await page.mouse.move(0, 0);
          await Bun.sleep(700);
        }
      };
      for (const scheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        await page.mouse.move(0, 0);
        const pane = await page.locator('[data-pane="right"]').boundingBox();
        check(pane !== null, "no pane box");
        const whole = async (name: string, control: Locator, covered = true) => {
          await control.first().waitFor({ state: "visible", timeout: T });
          const box = await control.first().boundingBox();
          check(box !== null && pane !== null, `${scheme}: ${name} has no box`);
          if (!box || !pane) return;
          check(
            box.x >= pane.x - 0.5 && box.x + box.width <= pane.x + pane.width + 0.5,
            `${scheme}: ${name} lies outside the pane: ${JSON.stringify(box)} vs ${JSON.stringify(pane)}`,
          );
          if (covered) {
            const hidden = await control.first().evaluate((el) => {
              const r = el.getBoundingClientRect();
              const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
              return top && (el === top || el.contains(top) || top.contains(el)) ? "" : `${top?.tagName}[${top?.getAttribute("data-part")}] ${top?.className}`;
            });
            check(!hidden, `${scheme}: ${name} is covered by another element: ${hidden}`);
          }
        };
        await whole("the model selector", page.locator('[data-part="model"]'));
        await whole("the effort selector", page.locator('[data-part="effort"]'));
        await whole("the context pie", page.locator('[data-part="context-pie"]'));
        await whole("the turn state", state(page));
        await whole("the composer", page.getByRole("textbox", { name: "Message" }));
        await whole("the question bar", page.locator('[data-part="ask-bar"]'), false);
        for (const b of await page.locator('[data-part="ask-bar"] button').all())
          await whole("a question button", b);
        const s = await state(page).evaluate((el) => {
          const cs = getComputedStyle(el);
          const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.5;
          return {
            ws: cs.whiteSpace,
            to: cs.textOverflow,
            ov: cs.overflow,
            title: el.getAttribute("title"),
            text: el.textContent ?? "",
            h: el.getBoundingClientRect().height,
            lh,
            sw: el.scrollWidth,
            cw: el.clientWidth,
          };
        });
        check(s.ws === "nowrap", `${scheme}: the turn state wraps (white-space ${s.ws})`);
        check(s.h <= s.lh * 1.5, `${scheme}: the turn state spans several lines (${s.h}px)`);
        check(
          s.to === "ellipsis" && s.ov === "hidden",
          `${scheme}: text-overflow ${s.to}, overflow ${s.ov}`,
        );
        check(
          s.sw > s.cw,
          `${scheme}: the turn state is not longer than its box (${s.sw} vs ${s.cw}), no ellipsis shows`,
        );
        check(
          s.title === s.text && s.text.includes(String(longTokens)),
          `${scheme}: title ${JSON.stringify(s.title)} vs text ${JSON.stringify(s.text)}`,
        );
        await tips(scheme, true);
      }
      // An open turn locks both selectors; the person stops the turn with the dot, then hovers.
      await state(page).hover();
      await pulse(page).click();
      await until(
        async () =>
          (await page.locator('[data-part="model"]').isDisabled()) === false,
        "the selectors to unlock after the turn stopped",
      );
      for (const scheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        await page.mouse.move(0, 0);
        await tips(scheme, false);
      }
    } else if (scenario === "48.4") {
      const page = await open([
        [assistant("m1", [{ type: "text", text: "A first answer." }]), done()],
      ]);
      await send(page, "remember this line");
      await page.locator('[data-part="reply"]').first().waitFor({ timeout: T });
      await until(async () => ((await state(page).textContent()) ?? "").trim() === "idle", "idle");
      check(
        (await page.locator('[data-part="model"]').getAttribute("data-value")) === "sonnet-advisor",
        "the model starts on Sonnet",
      );
      const before = launches().length;
      await page.locator('[data-part="model"]').click();
      await page.getByRole("option", { name: "Opus", exact: true }).click();
      await until(
        () =>
          launches().some(
            (l) =>
              (l.args as string[]).includes("claude-opus-5-5") &&
              (l.args as string[])[(l.args as string[]).indexOf("--model") + 1] ===
                "claude-opus-5-5",
          ),
        "the fake agent to restart on claude-opus-5-5",
      );
      check(launches().length > before, "no new launch");
      await until(
        async () =>
          (await page.locator('[data-part="model"]').getAttribute("data-value")) === "opus",
        "the model select to show Opus",
      );
      check(
        (
          (await page.locator('[data-part="model"]').innerText()) +
          (await page.locator('[data-part="model"]').getAttribute("data-value"))
        )
          .toLowerCase()
          .includes("opus"),
        "the model select does not show Opus",
      );
      await page.locator('[data-part="context-pie"]').click();
      const pop = page.locator('[data-part="context-popover"]');
      await pop.waitFor({ timeout: T });
      const header = await page.locator('[data-row="chat-header"]').boundingBox();
      const pb = await pop.boundingBox();
      const pie = await page.locator('[data-part="context-pie"]').boundingBox();
      // Read as: the popover opens upward from the pie, so it lies above the pie and starts above the row.
      check(
        header !== null && pb !== null && pie !== null && pb.y < header.y && pb.y + pb.height <= pie.y + 1,
        `the popover is not above the header row: ${JSON.stringify({ pb, header, pie })}`,
      );
      check(/\d+%/.test((await pop.textContent()) ?? ""), "the popover shows no percentage");
      const clear = pop.getByRole("button", { name: "Clear context" });
      await clear.waitFor({ timeout: 4000 });
      await clear.click();
      await until(
        async () =>
          (await page.locator('[data-part="message"]').count()) === 0 &&
          (await page.locator('[data-part="reply"]').count()) === 0,
        "the chat pane to show no messages",
      );
      await page.reload();
      await page.getByRole("textbox", { name: "Message" }).waitFor({ timeout: T });
      await page.waitForLoadState("networkidle");
      await Bun.sleep(500);
      check(
        (await page.locator('[data-part="message"]').count()) === 0 &&
          (await page.locator('[data-part="reply"]').count()) === 0,
        "the chat pane shows messages after reload",
      );
      const log = chatLog();
      check(
        log.includes("remember this line") && log.includes("A first answer."),
        `the chat log lost the earlier lines: ${JSON.stringify(log.slice(0, 300))}`,
      );
    } else if (scenario === "48.5") {
      ok(
        "add",
        "snippet",
        "--title",
        "A card with code",
        "--why",
        "Why of snippet.",
        "--parent",
        "how",
        "--body",
        "Run it like this:\n\n```ts\nconst cardAnswer = 1;\n```",
      );
      ok("accept", "snippet", "--actor", "you");
      const fence = "Here is code:\n\n```ts\nconst answer = 42;\n```";
      const page = await open([[assistant("m1", [{ type: "text", text: fence }]), done()]]);
      await page.goto(`${server?.base}/map/snippet`);
      const cardBox = page.locator('[data-pane="left"] .code-box').first();
      await cardBox.waitFor({ timeout: T });
      await send(page, "show me code");
      const chatBox = page.locator('[data-part="reply"] .code-box').first();
      await chatBox.waitFor({ timeout: T });
      check(
        ((await chatBox.textContent()) ?? "").includes("const answer = 42;"),
        "the reply box lacks the code",
      );
      const tag = chatBox.locator(".code-tag");
      check(
        (await tag.count()) === 1 && ((await tag.textContent()) ?? "").trim() === "ts",
        "no corner label ts in the reply box",
      );
      const pos = await chatBox.evaluate((el) => {
        const b = el.getBoundingClientRect();
        const t = (el.querySelector(".code-tag") as HTMLElement).getBoundingClientRect();
        return { right: b.right - t.right, top: t.top - b.top, w: b.width, tw: t.width };
      });
      check(
        pos.top < 20 && pos.right < pos.w / 2,
        `the label is not in the corner: ${JSON.stringify(pos)}`,
      );
      const look = (l: Locator) =>
        l.evaluate((el) => {
          const cs = getComputedStyle(el);
          const pre = el.querySelector("pre") as HTMLElement;
          const pcs = getComputedStyle(pre);
          const code = getComputedStyle(el.querySelector("code") as HTMLElement);
          return {
            border: `${cs.borderTopWidth} ${cs.borderTopStyle} ${cs.borderTopColor}`,
            radius: cs.borderTopLeftRadius,
            background: cs.backgroundColor,
            padding: cs.padding,
            font: `${code.fontFamily} ${code.fontSize}`,
            preBg: pcs.backgroundColor,
            color: code.color,
          };
        });
      const a = await look(cardBox);
      const b = await look(chatBox);
      check(
        JSON.stringify(a) === JSON.stringify(b),
        `the reply code box differs from the card code box: card ${JSON.stringify(a)} vs reply ${JSON.stringify(b)}`,
      );
      check(
        (await page.locator('[data-part="dead"]').count()) === 0,
        "the dead mark shows in the header row",
      );
    } else {
      throw new Error(`unknown scenario ${scenario}`);
    }
  },
  async () => {
    await browser.close().catch(async () => {});
    await server?.stop();
  },
);
