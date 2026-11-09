// The board view: five columns, a pulse on live builds, and a live update from the board log.
// The tests pass on structure; the screenshots of each state in both themes are evidence.
// See #ui-board-columns, #pipe-builder-running and #how-ui-states.
import { appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { emptyPort, mainPort } from "./ports";
import { expectPrinciples } from "./principles";

const SHOTS = "test-results/screens";
const EMPTY_PROJECT = `http://127.0.0.1:${emptyPort()}`;
const BOARD_LOG = join(tmpdir(), `werk-e2e-project-${mainPort()}`, ".werk", "board.jsonl");
const COLUMNS = ["blocked", "ready", "building", "merging", "done"];

function append(...events: object[]) {
  appendFileSync(BOARD_LOG, `${events.map((e) => JSON.stringify(e)).join("\n")}\n`);
}

async function shoot(page: Page, name: string) {
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.screenshot({ path: `${SHOTS}/state-board-${name}-${scheme}.png` });
  }
  await page.emulateMedia({ colorScheme: "light" });
}

const column = (page: Page, name: string) => page.locator(`[data-column="${name}"]`);
const ticket = (page: Page, id: string) => page.locator(`[data-ticket="${id}"]`);

test("the board address shows five columns with the fixture's tickets in their columns", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1800, height: 900 });
  await page.goto("/board");
  await expect(page.locator('[data-view="board"]')).toBeVisible();
  const names = await page
    .locator("[data-column]")
    .evaluateAll((els) => els.map((el) => el.getAttribute("data-column")));
  expect(names).toEqual(COLUMNS);
  await expect(column(page, "blocked").locator("[data-ticket]")).toHaveText([/fx\/6/]);
  await expect(ticket(page, "fx/6").locator('[data-part="ticket-reason"]')).toContainText(
    "waits on fx/5",
  );
  await expect(ticket(page, "fx/5")).toBeVisible();
  await expect(column(page, "ready").locator(`[data-ticket="fx/5"]`)).toHaveCount(1);
  await expect(column(page, "building").locator("[data-ticket]")).toHaveCount(2);
  await expect(column(page, "merging").locator(`[data-ticket="fx/2"]`)).toHaveCount(1);
  await expect(column(page, "done").locator(`[data-ticket="fx/1"]`)).toHaveCount(1);
  await expect(ticket(page, "fx/7")).toHaveCount(0);
  await shoot(page, "running");
});

test("columns share extra width, and a narrow pane keeps 200 pixels and scrolls sideways", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1800, height: 900 });
  await page.goto("/board");
  await expect(column(page, "done")).toBeVisible();
  const wide = await page
    .locator("[data-column]")
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().width));
  for (const width of wide) expect(width).toBeGreaterThan(200);
  expect(Math.max(...wide) - Math.min(...wide)).toBeLessThan(1);

  await page.setViewportSize({ width: 900, height: 900 });
  const narrow = await page
    .locator("[data-column]")
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().width));
  for (const width of narrow) expect(width).toBeGreaterThanOrEqual(199.5);
  const board = page.locator('[data-view="board"]');
  const scrolls = await board.evaluate((el) => el.scrollWidth > el.clientWidth + 1);
  expect(scrolls).toBe(true);
  await board.evaluate((el) => {
    el.scrollLeft = el.scrollWidth;
  });
  expect(await board.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
});

test("long titles truncate inside their card, and no control leaves the pane at its minimum width", async ({
  page,
}) => {
  await page.setViewportSize({ width: 800, height: 900 });
  await page.goto("/board");
  await expect(ticket(page, "fx/8")).toBeVisible();
  const title = ticket(page, "fx/8").locator('[data-part="ticket-title"]');
  expect(await title.getAttribute("title")).toContain("very long title");
  const fits = await title.evaluate((el) => {
    const card = el.closest("li")?.getBoundingClientRect();
    const own = el.getBoundingClientRect();
    return card !== undefined && own.right <= card.right + 0.5 && el.scrollWidth > el.clientWidth;
  });
  expect(fits).toBe(true);
  await expectPrinciples(page);
});

test("a building ticket pulses only while its session process is alive", async ({ page }) => {
  await page.goto("/board");
  await expect(ticket(page, "fx/4")).toBeVisible();
  // The fixture's session for fx/4 names a process that does not exist.
  await expect(ticket(page, "fx/4").locator('[data-part="pulse"]')).toHaveCount(0);
  await expect(ticket(page, "fx/3").locator('[data-part="pulse"]')).toHaveCount(0);
  // This test process is alive, so a session that names it makes fx/3 pulse, with no reload.
  append({
    type: "session_started",
    session: "e2e-live",
    pid: process.pid,
    log: "sessions/e2e-live.jsonl",
    ticket: "fx/3",
  });
  await expect(ticket(page, "fx/3").locator('[data-part="pulse"]')).toHaveCount(1);
  await expect(ticket(page, "fx/4").locator('[data-part="pulse"]')).toHaveCount(0);
  await shoot(page, "pulse");
});

test("a move written to the board log appears on the open page without a reload", async ({
  page,
}) => {
  await page.goto("/board");
  await expect(column(page, "ready").locator('[data-ticket="fx/9"]')).toBeVisible();
  await page.evaluate(() => {
    (window as unknown as { kept: boolean }).kept = true;
  });
  append({ type: "ticket_moved", id: "fx/9", to: "building" });
  await expect(column(page, "building").locator('[data-ticket="fx/9"]')).toBeVisible();
  await expect(column(page, "ready").locator('[data-ticket="fx/9"]')).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { kept?: boolean }).kept)).toBe(true);
});

test("a project with no tickets shows an empty board", async ({ page }) => {
  await page.goto(`${EMPTY_PROJECT}/board`);
  await expect(page.locator('[data-part="board-empty"]')).toContainText("No tickets");
  await expect(page.locator("[data-column]")).toHaveCount(5);
  await shoot(page, "empty");
});

test("with the board read held back, the view shows a placeholder with five columns", async ({
  page,
}) => {
  let release: (() => void) | undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/board", async (route) => {
    await held;
    return route.continue();
  });
  await page.goto("/board");
  const loading = page.locator('[data-view="board-loading"]');
  await expect(loading).toBeVisible();
  await shoot(page, "loading");
  release?.();
  await expect(loading).toHaveCount(0);
  await expect(column(page, "done")).toBeVisible();
});

test("a failed board read shows the failed state, and the retry button reads again", async ({
  page,
}) => {
  let fail = true;
  await page.route("**/api/board", (route) =>
    fail ? route.fulfill({ status: 500, body: "no" }) : route.continue(),
  );
  await page.goto("/board");
  const failed = page.locator('[data-part="board-failed"]');
  await expect(failed).toContainText("could not be read");
  await shoot(page, "failed");
  fail = false;
  await failed.getByRole("button", { name: "Read again" }).click();
  await expect(failed).toHaveCount(0);
  await expect(column(page, "done")).toBeVisible();
});
