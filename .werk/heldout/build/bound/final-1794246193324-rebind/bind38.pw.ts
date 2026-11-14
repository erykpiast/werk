// Held-out steps of build/38: the held-out badge on a done ticket's card, in a real browser against
// this checkout's own server.
import { spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

const base = process.env.WERK_BASE as string;
const main = join(import.meta.dirname, "..", "server", "cli", "main.ts");
const first = Number(process.env.WERK_PORT_FIRST);
const last = Number(process.env.WERK_PORT_LAST);

const lines = (events: object[]) => `${events.map((e) => JSON.stringify(e)).join("\n")}\n`;
const planned = (id: string, title: string, extra: object = {}) => ({
  type: "ticket_planned",
  id,
  title,
  ...extra,
});
const moved = (id: string, to: string) => ({ type: "ticket_moved", id, to });

/** A done ticket with one latest held-out result of the given step results. */
const doneWithResult = (id: string, results: string[]) => [
  planned(id, "The done ticket"),
  moved(id, "building"),
  moved(id, "merging"),
  moved(id, "done"),
  { type: "build_started", id, build: "b1", pid: 999999, cap: 3, stamp: { commit: "abc" } },
  {
    type: "held_out_result",
    id,
    build: "b1",
    pass: 1,
    steps: results.map((result, i) => ({ step: `${id.split("/")[1]}.${i + 1}`, result })),
  },
];

function free(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const s = createServer();
    s.once("error", () => resolve(false));
    s.listen(port, "127.0.0.1", () => s.close(() => resolve(true)));
  });
}

type Running = { url: string; stop: () => void };

async function start(events: object[]): Promise<Running> {
  const dir = mkdtempSync(join(tmpdir(), "werk-heldout-b38-"));
  cpSync(base, dir, { recursive: true });
  const map = join(dir, ".werk");
  mkdirSync(map, { recursive: true });
  writeFileSync(join(map, "board.jsonl"), lines(events));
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
        url,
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

const card = (page: import("@playwright/test").Page, id: string) =>
  page.locator(`[data-ticket="${id}"]`);

test("38.1 a red badge links to the follow-up ticket", async ({ page }) => {
  const s = await start([
    ...doneWithResult("app/1", ["red", "red", "green"]),
    planned("app/2", "The follow-up ticket", { source: "app/1" }),
  ]);
  try {
    await page.goto(`${s.url}/board`);
    await expect(card(page, "app/1")).toBeVisible({ timeout: 20000 });
    await expect(page.locator('[data-column="ready"] [data-ticket="app/2"]')).toBeVisible();
    const badge = card(page, "app/1").locator('[data-part="held-out-red"]');
    await expect(badge).toBeVisible();
    await expect(badge).toContainText("2");
    await badge.click();
    await expect(page.locator('[data-part="drawer-id"]')).toHaveText("app/2");
    await expect(page.locator('[data-part="drawer-title"]')).toHaveText("The follow-up ticket");
  } finally {
    s.stop();
  }
});

test("38.2 a red badge with no follow-up opens the drawer", async ({ page }) => {
  const s = await start(doneWithResult("app/1", ["red", "green"]));
  try {
    await page.goto(`${s.url}/board`);
    await expect(card(page, "app/1")).toBeVisible({ timeout: 20000 });
    const badge = card(page, "app/1").locator('[data-part="held-out-red"]');
    await expect(badge).toBeVisible();
    await expect(badge).toContainText("1");
    await badge.click();
    await expect(page.locator('[data-part="drawer"]')).toBeVisible();
    await expect(page.locator('[data-part="drawer-id"]')).toHaveText("app/1");
  } finally {
    s.stop();
  }
});

test("38.3 steps not run show a grey badge and no red badge", async ({ page }) => {
  const s = await start(doneWithResult("app/1", ["not-run", "not-run"]));
  try {
    await page.goto(`${s.url}/board`);
    await expect(card(page, "app/1")).toBeVisible({ timeout: 20000 });
    await expect(card(page, "app/1").locator('[data-part="held-out-not-run"]')).toBeVisible();
    await expect(card(page, "app/1").locator('[data-part="held-out-red"]')).toHaveCount(0);
  } finally {
    s.stop();
  }
});

test("38.4 only green steps show no badge", async ({ page }) => {
  const s = await start(doneWithResult("app/1", ["green", "green"]));
  try {
    await page.goto(`${s.url}/board`);
    await expect(card(page, "app/1")).toBeVisible({ timeout: 20000 });
    await expect(card(page, "app/1").locator('[data-part^="held-out"]')).toHaveCount(0);
    await expect(card(page, "app/1").locator("button")).toHaveCount(1);
  } finally {
    s.stop();
  }
});

test("38.5 the badge lies inside the card at the minimum column width", async ({ page }) => {
  const s = await start(doneWithResult("app/1", Array(12).fill("red")));
  try {
    await page.setViewportSize({ width: 900, height: 800 });
    await page.goto(`${s.url}/board`);
    await expect(card(page, "app/1")).toBeVisible({ timeout: 20000 });
    const width = await page
      .locator('[data-column="done"]')
      .evaluate((el) => el.getBoundingClientRect().width);
    expect(width).toBeGreaterThanOrEqual(200);
    expect(width).toBeLessThan(205);
    const badge = card(page, "app/1").locator('[data-part="held-out-red"]');
    await expect(badge).toBeVisible();
    await expect(badge).toContainText("12");
    const box = await badge.boundingBox();
    const cardBox = await card(page, "app/1").boundingBox();
    expect(box && cardBox).toBeTruthy();
    expect(box!.x).toBeGreaterThanOrEqual(cardBox!.x - 0.5);
    expect(box!.y).toBeGreaterThanOrEqual(cardBox!.y - 0.5);
    expect(box!.x + box!.width).toBeLessThanOrEqual(cardBox!.x + cardBox!.width + 0.5);
    expect(box!.y + box!.height).toBeLessThanOrEqual(cardBox!.y + cardBox!.height + 0.5);
  } finally {
    s.stop();
  }
});
