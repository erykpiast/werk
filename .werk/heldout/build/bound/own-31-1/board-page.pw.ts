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
  const dir = mkdtempSync(join(tmpdir(), "werk-heldout-board-"));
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
const inColumn = (page: Page, name: string) =>
  column(page, name)
    .locator("[data-ticket]")
    .evaluateAll((els) => els.map((el) => el.getAttribute("data-ticket")));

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
  planned("t/6", "Archived one"),
  { type: "ticket_archived", id: "t/6" },
];

test("35.1 five columns with every ticket in its column", async ({ page }) => {
  const s = await start(FIVE);
  try {
    await page.goto(`${s.url}/board`);
    await expect(page.locator("[data-column]")).toHaveCount(5, { timeout: 20000 });
    const names = await page
      .locator("[data-column]")
      .evaluateAll((els) => els.map((el) => el.getAttribute("data-column")));
    expect(names).toEqual(COLUMNS);
    expect(await inColumn(page, "blocked")).toEqual(["t/1"]);
    expect(await inColumn(page, "ready")).toEqual(["t/2"]);
    expect(await inColumn(page, "building")).toEqual(["t/3"]);
    expect(await inColumn(page, "merging")).toEqual(["t/4"]);
    expect(await inColumn(page, "done")).toEqual(["t/5"]);
    const titles: Record<string, string> = {
      "t/1": "Blocked one",
      "t/2": "Ready one",
      "t/3": "Building one",
      "t/4": "Merging one",
      "t/5": "Done one",
    };
    for (const [id, title] of Object.entries(titles)) {
      const card = page.locator(`[data-ticket="${id}"]`);
      await expect(card).toContainText(id);
      await expect(card).toContainText(title);
    }
    await expect(page.locator('[data-ticket="t/1"]')).toContainText("waits on t/9");
    await expect(page.locator('[data-ticket="t/6"]')).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText("Archived one");
  } finally {
    s.stop();
  }
});

test("35.2 a building ticket pulses only while its process is alive", async ({ page }) => {
  const s = await start([
    ...FIVE,
    planned("t/7", "Second building"),
    moved("t/7", "building"),
    {
      type: "session_started",
      session: "alive",
      pid: process.pid,
      log: "a.jsonl",
      ticket: "t/3",
    },
    {
      type: "session_started",
      session: "dead",
      pid: deadPid(),
      log: "b.jsonl",
      ticket: "t/7",
    },
  ]);
  try {
    await page.goto(`${s.url}/board`);
    await expect(page.locator("[data-column]")).toHaveCount(5, { timeout: 20000 });
    await expect(page.locator('[data-ticket="t/3"] [data-part="pulse"]')).toBeVisible();
    await expect(page.locator('[data-ticket="t/7"]')).toBeVisible();
    await expect(page.locator('[data-ticket="t/7"] [data-part="pulse"]')).toHaveCount(0);
    for (const id of ["t/1", "t/2", "t/4", "t/5"]) {
      await expect(page.locator(`[data-ticket="${id}"] [data-part="pulse"]`)).toHaveCount(0);
    }
    await expect(page.locator('[data-view="board"] [data-part="pulse"]')).toHaveCount(1);
  } finally {
    s.stop();
  }
});

test("35.3 a move written to the board log shows without a reload", async ({ page }) => {
  const s = await start(FIVE);
  try {
    await page.goto(`${s.url}/board`);
    await expect(column(page, "ready").locator('[data-ticket="t/2"]')).toBeVisible({
      timeout: 20000,
    });
    await page.evaluate(() => {
      (window as unknown as { marker: string }).marker = "same page";
    });
    appendFileSync(s.board, lines([moved("t/2", "building")]));
    await expect(column(page, "building").locator('[data-ticket="t/2"]')).toBeVisible({
      timeout: 20000,
    });
    await expect(column(page, "ready").locator('[data-ticket="t/2"]')).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { marker?: string }).marker)).toBe(
      "same page",
    );
  } finally {
    s.stop();
  }
});

test("35.4 a narrow pane keeps the width, scrolls and truncates", async ({ page }) => {
  const s = await start([...FIVE, planned("t/8", LONG)]);
  try {
    await page.setViewportSize({ width: 900, height: 800 });
    await page.goto(`${s.url}/board`);
    await expect(page.locator("[data-column]")).toHaveCount(5, { timeout: 20000 });
    const widths = await page
      .locator("[data-column]")
      .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().width));
    for (const w of widths) expect(w).toBeGreaterThanOrEqual(200);
    // The row scrolls sideways: the done column is out of view until the row scrolls.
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
    await scroller.evaluate((el) => {
      (el as HTMLElement).scrollLeft = (el as HTMLElement).scrollWidth;
    });
    await expect(column(page, "done")).toBeInViewport();
    const title = page.locator('[data-ticket="t/8"] [data-part="ticket-title"]');
    const fits = await title.evaluate((el) => ({
      cut: el.scrollWidth > el.clientWidth,
      inside:
        el.getBoundingClientRect().right <=
        (el.closest("[data-ticket]") as Element).getBoundingClientRect().right + 0.5,
    }));
    expect(fits).toEqual({ cut: true, inside: true });
    // No control sticks out past the right edge of the window.
    await scroller.evaluate((el) => {
      (el as HTMLElement).scrollLeft = 0;
    });
    const out = await page.evaluate(() => {
      const width = document.documentElement.clientWidth;
      const bad: string[] = [];
      for (const el of document.querySelectorAll(
        "button, input, textarea, select, a, [role=button]",
      )) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (r.right > width + 0.5 || r.left < -0.5)
          bad.push(`${el.tagName} ${el.textContent?.slice(0, 20)} ${r.left}-${r.right}`);
      }
      return { bad, overflow: document.documentElement.scrollWidth > width };
    });
    expect(out).toEqual({ bad: [], overflow: false });
  } finally {
    s.stop();
  }
});

test("35.5 an address after the board address is not found", async ({ page }) => {
  const s = await start(FIVE);
  try {
    const res = await page.goto(`${s.url}/board/extra`);
    expect(res?.status()).toBe(404);
    await expect(page.locator("body")).toContainText(/not found/i);
    await expect(page.locator("[data-column]")).toHaveCount(0);
  } finally {
    s.stop();
  }
});

test("35.6 a failed read shows a message instead of the columns", async ({ page }) => {
  const s = await start(FIVE);
  try {
    await page.route("**/api/board", (route) => route.abort());
    await page.goto(`${s.url}/board`);
    await expect(page.locator("body")).toContainText(/could not be read/i, { timeout: 20000 });
    await expect(page.locator("[data-column]")).toHaveCount(0);
    await expect(page.locator("[data-ticket]")).toHaveCount(0);
  } finally {
    s.stop();
  }
});
