import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";

const base = process.env.WERK_BASE as string;
const main = join(import.meta.dirname, "..", "server", "cli", "main.ts");
const first = Number(process.env.WERK_PORT_FIRST);
const last = Number(process.env.WERK_PORT_LAST);
const COLUMNS = ["blocked", "ready", "building", "merging", "done"];
const LONG = `A ticket whose title runs on and on well past the width of any column ${"very ".repeat(30)}end`;

const lines = (events: object[]) => `${events.map((e) => JSON.stringify(e)).join("\n")}\n`;
const planned = (id: string, title: string) => ({ type: "ticket_planned", id, title });
const moved = (id: string, to: string, reason?: string) => ({
  type: "ticket_moved",
  id,
  to,
  ...(reason === undefined ? {} : { reason }),
});

function deadPid(): number {
  const child = spawnSync("true");
  if (child.pid === undefined) throw new Error("no pid");
  return child.pid;
}

function free(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const s = createServer();
    s.once("error", () => resolve(false));
    s.listen(port, "127.0.0.1", () => s.close(() => resolve(true)));
  });
}

type Running = { dir: string; url: string; board: string; stop: () => void };

/** A scratch project from the base with the given board log, served by this checkout's own command line. */
async function start(events: object[]): Promise<Running> {
  const dir = mkdtempSync(join(tmpdir(), "werk-heldout-b35-"));
  cpSync(base, dir, { recursive: true });
  const board = join(dir, ".werk", "board.jsonl");
  mkdirSync(join(dir, ".werk"), { recursive: true });
  writeFileSync(board, lines(events));
  const offset = Math.floor(Math.random() * (last - first + 1));
  for (let i = 0; i <= last - first; i++) {
    const port = first + ((offset + i) % (last - first + 1));
    if (!(await free(port))) continue;
    const proc = spawn("bun", [main, "serve", "--dev", "--port", String(port)], {
      cwd: dir,
      stdio: "ignore",
    });
    const url = `http://127.0.0.1:${port}`;
    const end = Date.now() + 40000;
    let up = false;
    while (Date.now() < end && proc.exitCode === null && proc.signalCode === null) {
      try {
        if ((await fetch(`${url}/api/board`)).status === 200) {
          up = true;
          break;
        }
      } catch {}
      await new Promise((r) => setTimeout(r, 200));
    }
    if (up) {
      return {
        dir,
        url,
        board,
        stop: () => {
          proc.kill();
          rmSync(dir, { recursive: true, force: true });
        },
      };
    }
    proc.kill();
  }
  throw new Error("no server started");
}

const column = (page: Page, name: string) => page.locator(`[data-column="${name}"]`);

const FIVE = [
  planned("t/1", "Blocked one"),
  moved("t/1", "blocked", "waits on t/9"),
  planned("t/2", "Ready one"),
  planned("t/3", "Building one"),
  moved("t/3", "building"),
  planned("t/4", "Merging one"),
  moved("t/4", "building"),
  moved("t/4", "merging"),
  planned("t/5", "Done one"),
  moved("t/5", "building"),
  moved("t/5", "merging"),
  moved("t/5", "done"),
];

test("35.4 a narrow pane keeps the column width, scrolls sideways and truncates long titles", async ({ page }) => {
  const s = await start([...FIVE, planned("t/8", LONG)]);
  try {
    // A pane narrower than five columns of 200 pixels.
    await page.setViewportSize({ width: 900, height: 800 });
    await page.goto(`${s.url}/board`);
    await expect(page.locator("[data-column]")).toHaveCount(5, { timeout: 20000 });
    const widths = await page
      .locator("[data-column]")
      .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().width));
    for (const w of widths) expect(w).toBeGreaterThanOrEqual(200);
    // The board scrolls sideways: the done column is out of view until the row scrolls.
    const scroller = await column(page, "done").evaluateHandle((el) => {
      let n: HTMLElement | null = el.parentElement;
      while (n && n.scrollWidth <= n.clientWidth) n = n.parentElement;
      return n;
    });
    const sizes = await scroller.evaluate((el) =>
      el ? { all: (el as HTMLElement).scrollWidth, shown: (el as HTMLElement).clientWidth } : null,
    );
    expect(sizes).not.toBeNull();
    expect(sizes!.all).toBeGreaterThan(sizes!.shown);
    expect(await column(page, "done").evaluate((el) => el.getBoundingClientRect().right)).toBeGreaterThan(900);
    await scroller.evaluate((el) => {
      (el as HTMLElement).scrollLeft = (el as HTMLElement).scrollWidth;
    });
    await expect(column(page, "done")).toBeInViewport();
    // The long title is cut off inside its card.
    const title = page.locator('[data-ticket="t/8"] [data-part="ticket-title"]');
    const fits = await title.evaluate((el) => ({
      cut: el.scrollWidth > el.clientWidth,
      inside:
        el.getBoundingClientRect().right <=
        (el.closest("[data-ticket]") as Element).getBoundingClientRect().right + 0.5,
    }));
    expect(fits).toEqual({ cut: true, inside: true });
    // No control sticks out past the edge of the pane. A control in the scrolling row may sit past the edge
    // until the row scrolls, so it must lie within what the row can scroll to.
    await scroller.evaluate((el) => {
      (el as HTMLElement).scrollLeft = 0;
    });
    const out = await page.evaluate((scrollerEl) => {
      const width = document.documentElement.clientWidth;
      const row = scrollerEl as HTMLElement;
      const rowBox = row.getBoundingClientRect();
      const bad: string[] = [];
      for (const el of document.querySelectorAll("button, input, textarea, select, a, [role=button]")) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        const inRow = row.contains(el);
        const right = inRow ? r.right - rowBox.left + row.scrollLeft : r.right;
        const limit = inRow ? row.scrollWidth : width;
        if (right > limit + 0.5 || r.left < -0.5)
          bad.push(`${el.tagName} ${el.textContent?.slice(0, 20)} ${r.left}-${r.right}`);
      }
      return { bad, overflow: document.documentElement.scrollWidth > width };
    }, scroller);
    expect(out).toEqual({ bad: [], overflow: false });
  } finally {
    s.stop();
  }
});
