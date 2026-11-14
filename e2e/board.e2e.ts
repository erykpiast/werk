// The board view: five columns, a pulse on live builds, and a live update from the board log.
// The tests pass on structure; the screenshots of each state in both themes are evidence.
// See #ui-board-columns, #pipe-builder-running and #how-ui-states.
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { emptyPort, mainPort } from "./ports";
import { expectPrinciples } from "./principles";

const SHOTS = "test-results/screens";
const EMPTY_PROJECT = `http://127.0.0.1:${emptyPort()}`;
const MAP_DIR = join(tmpdir(), `werk-e2e-project-${mainPort()}`, ".werk");
const BOARD_LOG = join(MAP_DIR, "board.jsonl");
const MAP_LOG = join(MAP_DIR, "log.jsonl");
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
  await expect(ticket(page, "fx/6")).toHaveAttribute("title", /waits on fx\/5/);
  await expect(ticket(page, "fx/6").locator('[data-part="ticket-reason"]')).toHaveCount(0);
  await expect(ticket(page, "fx/5")).toBeVisible();
  await expect(column(page, "ready").locator(`[data-ticket="fx/5"]`)).toHaveCount(1);
  await expect(column(page, "building").locator("[data-ticket]")).toHaveCount(2);
  await expect(column(page, "merging").locator(`[data-ticket="fx/2"]`)).toHaveCount(1);
  await expect(column(page, "done").locator(`[data-ticket="fx/1"]`)).toHaveCount(1);
  // An archived ticket keeps its column and says so until a restore.
  await expect(ticket(page, "fx/7").locator('[data-part="ticket-archived"]')).toBeVisible();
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
    return card !== undefined && own.right <= card.right + 0.5 && el.scrollHeight > el.clientHeight;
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

// The drawer tests plan their own tickets, in a subtree that no other test reads.
// See #ui-board-drawer.
const BRIEF = (title: string) => `title: ${title}
cites: checkout, receipts
blocked_by: 1
stories: 76
touches: board view, session log

## What to build

The drawer brief of ${title}.

## Acceptance criteria

- [ ] The drawer opens.
- [ ] The drawer closes.

## Checks

- \`make test\`
- \`make e2e\`
`;

function plan(number: number, title: string) {
  const folder = join(MAP_DIR, "plans", "dr", "tickets");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, `${number}-drawer.md`), BRIEF(title));
}

const build = (id: string, name: string) => ({
  type: "build_started",
  build: name,
  id,
  pid: process.pid,
  cap: 5,
  stamp: { commit: "e2e" },
});

const mapEvent = (...events: object[]) =>
  appendFileSync(MAP_LOG, `${events.map((e) => JSON.stringify(e)).join("\n")}\n`);

const drawer = (page: Page) => page.locator('[data-part="drawer"]');

test("a click on a ticket opens its drawer with the brief, the relations and the followed cards", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1800, height: 1000 });
  plan(1, "A ticket with a full brief");
  append(
    {
      type: "ticket_planned",
      id: "dr/1",
      title: "A ticket with a full brief",
      blocked_by: ["fx/5"],
    },
    build("dr/1", "dr-b1"),
    {
      type: "pass_recorded",
      build: "dr-b1",
      pass: 1,
      result: "red",
      class: "code",
      gate: { kind: "check", name: "test" },
    },
    {
      type: "pass_recorded",
      build: "dr-b1",
      pass: 2,
      result: "red",
      class: "code",
      gate: { kind: "check", name: "test" },
    },
  );
  mapEvent({
    type: "obligation_opened",
    id: "build-dr-b1",
    build: "dr-b1",
    ticket: "dr/1",
    cards: ["checkout", "receipts"],
  });
  // Only a decided card can be followed, and the two roots are decided.
  mapEvent({
    type: "obligation_closed",
    id: "build-dr-b1",
    how: "followed",
    cards: ["what", "how"],
  });
  await page.goto("/board");
  await ticket(page, "dr/1").locator("button").click();
  await expect(drawer(page)).toBeVisible();
  await expect(drawer(page).locator('[data-part="drawer-title"]')).toHaveText(
    "A ticket with a full brief",
  );
  await expect(drawer(page).locator('[data-part="brief"]')).toContainText(
    "The drawer brief of A ticket with a full brief.",
  );
  await expect(drawer(page).locator('[data-part="criteria"] li')).toHaveCount(2);
  await expect(drawer(page).locator('[data-part="cites"] a')).toHaveCount(2);
  await expect(drawer(page).locator('[data-part="blockers"]')).toContainText("fx/5");
  await expect(drawer(page).locator('[data-part="retries"]')).toContainText("2 of 5");
  await expect(drawer(page).locator('[data-part="touches"]')).toContainText("session log");
  await expect(drawer(page).locator('[data-part="checks"]')).toContainText("make e2e");
  const none = drawer(page).locator('[data-part="no-new-card"]');
  await expect(none).toContainText("No new card");
  await expect(none).toContainText("#what");
  await expect(none).toContainText("#how");
  // Each column shows two cards and scrolls.
  const list = column(page, "ready").locator("ul");
  expect(await list.evaluate((el) => getComputedStyle(el).overflowY)).toBe("auto");
  // A click on a cited card opens it on the map, inside the page.
  await drawer(page).locator('[data-card-link="checkout"]').click();
  await expect(page).toHaveURL(/\/map\/checkout$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/board$/);
  await ticket(page, "dr/1").locator("button").click();
  await shoot(page, "drawer");
  await expectPrinciples(page);
});

test("Archive without the token is refused, and with it the ticket stays marked archived", async ({
  page,
}) => {
  plan(2, "A ticket to archive");
  append({ type: "ticket_planned", id: "dr/2", title: "A ticket to archive" });
  await page.goto("/board");
  const refused = await page.request.post(`/api/ticket-archive/${encodeURIComponent("dr/2")}`);
  expect(refused.status()).toBe(403);
  await expect(ticket(page, "dr/2")).toBeVisible();
  await ticket(page, "dr/2").locator("button").click();
  await drawer(page).locator('[data-part="archive"]').click();
  await expect(ticket(page, "dr/2").locator('[data-part="ticket-archived"]')).toBeVisible();
  await expect(drawer(page).locator('[data-part="archive"]')).toHaveCount(0);
});

test("a ticket with a proposed decision card shows it marked proposal", async ({ page }) => {
  plan(3, "A ticket with a decision");
  mapEvent({
    type: "added",
    id: "dr-proposed",
    kind: "card",
    title: "A card a build decided",
    why: "w",
    body: "",
    parent: "how-stack",
  });
  append(
    { type: "ticket_planned", id: "dr/3", title: "A ticket with a decision" },
    build("dr/3", "dr-b3"),
    {
      type: "decision_recorded",
      id: "dr/3",
      build: "dr-b3",
      question: "q",
      options: [{ label: "x" }, { label: "y" }],
      chosen: 0,
      rule: "A card a build decided",
      why: "w",
      review: "r",
      refines: "how-stack",
      basis: [],
    },
    { type: "decision_proposed", id: "dr/3 d1", card: "dr-proposed" },
  );
  await page.goto("/board");
  await ticket(page, "dr/3").locator("button").click();
  const row = drawer(page).locator('[data-decision-card="dr-proposed"]');
  await expect(row).toHaveAttribute("data-state", "proposal");
  await expect(row.locator('[data-part="decision-state"]')).toHaveText("proposal");
  await expect(drawer(page).locator('[data-part="no-new-card"]')).toHaveCount(0);
});

test("a building ticket's drawer shows new session log lines without a reload", async ({
  page,
}) => {
  plan(4, "A ticket that builds");
  const logPath = join(MAP_DIR, "sessions", "dr-live.jsonl");
  mkdirSync(join(MAP_DIR, "sessions"), { recursive: true });
  const stored = (text: string, at: string) =>
    `${JSON.stringify({ at, line: JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text }] } }) })}\n`;
  writeFileSync(logPath, stored("first line", "2026-11-09T10:00:00.000Z"));
  append(
    { type: "ticket_planned", id: "dr/4", title: "A ticket that builds" },
    { type: "ticket_moved", id: "dr/4", to: "building" },
    {
      type: "session_started",
      session: "dr-live",
      pid: process.pid,
      log: "sessions/dr-live.jsonl",
      ticket: "dr/4",
    },
  );
  await page.goto("/board");
  await ticket(page, "dr/4").locator("button").click();
  const lines = drawer(page).locator('[data-part="log-line"]');
  await expect(lines).toHaveCount(1);
  await expect(lines.first()).toContainText("2026-11-09T10:00:00.000Z");
  await page.evaluate(() => {
    (window as unknown as { kept: boolean }).kept = true;
  });
  appendFileSync(logPath, stored("second line", "2026-11-09T10:00:05.000Z"));
  await expect(lines).toHaveCount(2);
  await expect(lines.nth(1)).toContainText("second line");
  expect(await page.evaluate(() => (window as unknown as { kept?: boolean }).kept)).toBe(true);
  // The log goes when the ticket leaves building.
  append({ type: "ticket_moved", id: "dr/4", to: "ready", reason: "the loop stopped" });
  await expect(drawer(page).locator('[data-part="drawer-log"]')).toHaveCount(0);
});

test("a ticket's passes are one flat row of tabs, coloured by state, with a gap before the second build", async ({
  page,
}) => {
  plan(6, "A ticket with two builds");
  const pass = (build: string, n: number, result: string) => ({
    type: "pass_recorded",
    build,
    pass: n,
    result,
    ...(result === "red" ? { gate: { kind: "check", name: "make test" }, class: "code" } : {}),
  });
  append(
    { type: "ticket_planned", id: "dr/6", title: "A ticket with two builds" },
    { type: "ticket_moved", id: "dr/6", to: "building" },
    build("dr/6", "dr6-b1"),
    pass("dr6-b1", 1, "red"),
    pass("dr6-b1", 2, "green"),
    { type: "build_ended", build: "dr6-b1", result: "green", reason: "all green" },
    build("dr/6", "dr6-b2"),
    pass("dr6-b2", 1, "red"),
  );
  await page.setViewportSize({ width: 800, height: 900 });
  await page.goto(`/board/${encodeURIComponent("dr/6")}`);
  const tabs = page.locator('[data-part="pass-tab"]');
  await expect(tabs).toHaveText(["1 - 1", "1 - 2", "2 - 1", "2 - 2"]);
  await expect(tabs.nth(0)).toHaveAttribute("data-state", "failed");
  await expect(tabs.nth(1)).toHaveAttribute("data-state", "passed");
  await expect(tabs.nth(3)).toHaveAttribute("data-state", "running");
  await expect(tabs.nth(3)).toHaveAttribute("aria-selected", "true");
  const [a, b, c] = await tabs.evaluateAll((els) =>
    els.map((el) => ({
      left: el.getBoundingClientRect().left,
      right: el.getBoundingClientRect().right,
    })),
  );
  expect((c?.left ?? 0) - (b?.right ?? 0)).toBeGreaterThan((b?.left ?? 0) - (a?.right ?? 0));
  await tabs.nth(0).click();
  await expect(tabs.nth(0)).toHaveAttribute("aria-selected", "true");
  await expectPrinciples(page);
  await shoot(page, "pass-tabs");
});

test("a ticket that no build started shows an empty look in place of the tabs", async ({
  page,
}) => {
  plan(7, "A ticket never built");
  append({ type: "ticket_planned", id: "dr/7", title: "A ticket never built" });
  await page.goto(`/board/${encodeURIComponent("dr/7")}`);
  await expect(page.locator('[data-part="passes-empty"]')).toBeVisible();
  await expect(page.locator('[data-part="pass-tab"]')).toHaveCount(0);
});

test("a folded sidebar stays folded after a reload", async ({ page }) => {
  plan(5, "A ticket for the sidebar");
  append({ type: "ticket_planned", id: "dr/5", title: "A ticket for the sidebar" });
  await page.goto("/board");
  await ticket(page, "dr/5").locator("button").click();
  await expect(drawer(page).locator('[data-part="sidebar"]')).toBeVisible();
  await drawer(page).locator('[data-part="sidebar-fold"]').click();
  await expect(drawer(page).locator('[data-part="rail"]')).toBeVisible();
  await page.reload();
  await ticket(page, "dr/5").locator("button").click();
  await expect(drawer(page).locator('[data-part="rail"]')).toBeVisible();
  await expect(drawer(page).locator('[data-part="sidebar"]')).toHaveCount(0);
  await drawer(page).locator('[data-part="sidebar-unfold"]').click();
  await expect(drawer(page).locator('[data-part="sidebar"]')).toBeVisible();
});

const stampOf = { commit: "e2e" };

test("a subtree with a stopped run offers Resume and Restart… on its card and its plan card, and a running ancestor disables both", async ({
  page,
}) => {
  append(
    { type: "ticket_planned", id: "retry-delay/1", title: "A ticket left from a stopped run" },
    { type: "ticket_planned", id: "retry-delay/2", title: "A second unfinished ticket" },
    { type: "run_started", run: "rd1", subtree: "retry-delay", pid: process.pid, stamp: stampOf },
    { type: "run_ended", run: "rd1", how: "stopped", reason: "stopped by SIGINT" },
  );
  await page.setViewportSize({ width: 1800, height: 900 });
  await page.goto("/board");
  const line = page.locator('[data-plan-card="retry-delay"]');
  await expect(line.locator('[data-part="plan-detail"]')).toContainText("stopped by SIGINT");
  await expect(line.locator('[data-action="resume"]')).toBeEnabled();
  await expect(line.locator('[data-action="restart"]')).toBeEnabled();
  const width = async (loc: ReturnType<Page["locator"]>) => (await loc.boundingBox())?.width ?? 0;
  expect(await width(line.locator('[data-action="resume"]'))).toBeGreaterThan(
    await width(line.locator('[data-action="restart"]')),
  );

  await shoot(page, "resume-plan-card");
  // The confirmation lists what a restart ends before anything changes.
  await line.locator('[data-action="restart"]').click();
  const confirm = page.locator('[data-part="restart-confirm"]');
  await expect(confirm.locator('[data-end="ticket"]')).toHaveCount(2);
  await expect(confirm).toContainText("Archive retry-delay/1");
  await shoot(page, "restart-confirm");
  await page.setViewportSize({ width: 800, height: 900 });
  await expectPrinciples(page);
  await page.setViewportSize({ width: 1800, height: 900 });
  await expect(column(page, "ready").locator('[data-ticket="retry-delay/1"]')).toHaveCount(1);
  await confirm.locator('[data-answer="cancel"]').click();
  await expect(confirm).toHaveCount(0);

  // The map card shows the same state and the same actions, and links to the board.
  await page.goto("/map/retry-delay");
  const hero = page.locator('[data-part="subtree-run"][data-where="hero"]');
  await expect(hero.locator('[data-part="run-state"]')).toContainText("stopped by SIGINT");
  await expect(hero.locator('[data-action="resume"]')).toBeEnabled();
  await expect(hero.locator('[data-action="restart"]')).toBeEnabled();
  await expect(hero.locator('[data-part="board-link"]')).toHaveAttribute("href", "/board");
  await expect(hero.locator('[data-action="build"]')).toHaveCount(0);
  await expect(page.locator('[data-part="build"]')).toHaveCount(0);
  // Resume is the larger control, on the card and on the plan card.
  expect(await width(hero.locator('[data-action="resume"]'))).toBeGreaterThan(
    await width(hero.locator('[data-action="restart"]')),
  );
  await shoot(page, "resume-hero");
  await page.setViewportSize({ width: 800, height: 900 });
  await expectPrinciples(page);
  await page.setViewportSize({ width: 1800, height: 900 });

  // A run in progress on an ancestor disables both and names that run.
  append({
    type: "plan_started",
    plan: "plan-checkout",
    subtree: "checkout",
    pid: process.pid,
    stamp: stampOf,
  });
  append({
    type: "run_started",
    run: "rd2",
    subtree: "checkout",
    pid: process.pid,
    stamp: stampOf,
  });
  await expect(hero.locator('[data-action="resume"]')).toBeDisabled();
  await expect(hero.locator('[data-action="restart"]')).toBeDisabled();
  await expect(hero.locator('[data-part="blocked-by"]')).toContainText("checkout");
  await expect(hero.locator('[data-part="blocked-by"] a')).toHaveAttribute(
    "href",
    "/board#plan-checkout",
  );
  await shoot(page, "resume-blocked-hero");
  // At the minimum pane width every control stays whole.
  await page.setViewportSize({ width: 800, height: 900 });
  await expect(hero.locator('[data-action="resume"]')).toBeVisible();
  await expectPrinciples(page);
  await page.setViewportSize({ width: 1800, height: 900 });
  // The link opens the blocking run's plan card on the board.
  await hero.locator('[data-part="blocked-by"] a').click();
  await expect(page.locator('[data-plan-card="checkout"]')).toHaveAttribute(
    "data-selected",
    "true",
  );
  await expect(line.locator('[data-action="resume"]')).toBeDisabled();
  await expect(line.locator('[data-action="restart"]')).toBeDisabled();
  await expect(line.locator('[data-part="blocked-by"]')).toContainText("checkout");
  await shoot(page, "resume-blocked");
  await page.setViewportSize({ width: 800, height: 900 });
  await expectPrinciples(page);
  await page.setViewportSize({ width: 1800, height: 900 });
  append(
    { type: "run_ended", run: "rd2", how: "stopped", reason: "test over" },
    { type: "plan_ended", plan: "plan-checkout", how: "ok", reason: "test over" },
  );
});

test("a Resume request without the token is refused", async ({ page }) => {
  const refused = await page.request.post("/api/subtree-resume/retry-delay");
  expect(refused.status()).toBe(403);
  const restart = await page.request.post("/api/subtree-restart/retry-delay");
  expect(restart.status()).toBe(403);
});

test("a decided card shows Build enabled, and one whose first tier holds an open card shows it grey with the blocker linked", async ({
  page,
}) => {
  const decided = (id: string, parent = "what") => [
    { type: "added", id, kind: "card", title: `Card ${id}`, why: "w", parent },
    { type: "accepted", id },
    { type: "who_set", id, who: "me" },
    { type: "killed", id, form: "revisit" },
    { type: "status_set", id, status: "decided" },
  ];
  mapEvent(
    ...decided("bld-ok"),
    ...decided("bld-stuck"),
    {
      type: "added",
      id: "bld-open",
      kind: "card",
      title: "Not yet decided",
      why: "w",
      parent: "bld-stuck",
    },
    { type: "accepted", id: "bld-open" },
  );
  await page.setViewportSize({ width: 1800, height: 900 });
  await page.goto("/map/bld-ok");
  const ok = page.locator('[data-part="build"]');
  await expect(ok.locator('[data-action="build"]')).toBeEnabled();
  await expect(ok.locator('[data-part="build-blockers"]')).toHaveCount(0);
  await shoot(page, "build-enabled");

  await page.goto("/map/bld-stuck");
  const stuck = page.locator('[data-part="build"]');
  await expect(stuck.locator('[data-action="build"]')).toBeDisabled();
  await expect(stuck.locator('[data-blocker="bld-open"]')).toHaveAttribute("href", "/map/bld-open");
  await shoot(page, "build-disabled");

  // At the minimum pane width every control stays whole.
  await page.setViewportSize({ width: 800, height: 900 });
  await expect(stuck.locator('[data-action="build"]')).toBeVisible();
  await expectPrinciples(page);
});

test("a subtree whose tickets are all done shows Build again on its map card", async ({ page }) => {
  append(
    { type: "ticket_planned", id: "bld-ok/1", title: "A merged ticket" },
    { type: "ticket_moved", id: "bld-ok/1", to: "building" },
    { type: "ticket_moved", id: "bld-ok/1", to: "merging" },
    { type: "ticket_moved", id: "bld-ok/1", to: "done" },
  );
  await page.setViewportSize({ width: 1800, height: 900 });
  await page.goto("/map/bld-ok");
  await expect(page.locator('[data-part="build"] [data-action="build"]')).toBeEnabled();
  await expect(page.locator('[data-action="resume"]')).toHaveCount(0);
  await shoot(page, "build-all-done");
});

test("a Build request without the token is refused", async ({ page }) => {
  expect((await page.request.post("/api/subtree-build/bld-ok")).status()).toBe(403);
});

// The ticket view tests plan their own tickets, in a subtree that no other test reads.
// See #ui-board-ticket-view.
function planView(number: number, title: string) {
  const folder = join(MAP_DIR, "plans", "tv", "tickets");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, `${number}-view.md`), BRIEF(title));
}

test("a ticket opens in a full view at its own address, with the brief and the blocker graph in a rail", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1800, height: 1000 });
  planView(1, "A blocker that builds");
  planView(2, "A blocker that waits");
  planView(3, "A ticket with two blockers");
  planView(4, "A ticket that waits on the third");
  append(
    { type: "ticket_planned", id: "tv/1", title: "A blocker that builds" },
    { type: "ticket_planned", id: "tv/2", title: "A blocker that waits" },
    {
      type: "ticket_planned",
      id: "tv/3",
      title: "A ticket with two blockers",
      blocked_by: ["tv/1", "tv/2"],
    },
    {
      type: "ticket_planned",
      id: "tv/4",
      title: "A ticket that waits on the third",
      blocked_by: ["tv/3"],
    },
    { type: "ticket_moved", id: "tv/1", to: "building" },
    { type: "ticket_moved", id: "tv/3", to: "blocked", reason: "waits on tv/1 and tv/2" },
  );
  await page.goto("/board");
  await ticket(page, "tv/3").locator("button").click();
  await drawer(page).locator('[data-part="open-full"]').click();
  await expect(page).toHaveURL(/\/board\/tv%2F3$/);
  const view = page.locator('[data-view="ticket"]');
  await expect(view.locator('[data-part="ticket-title"]')).toHaveText("A ticket with two blockers");
  await expect(view.locator('[data-part="state-chip"]')).toHaveText("blocked");
  await expect(view.locator('[data-part="brief"]')).toContainText("The drawer brief of");
  await expect(view.locator('[data-part="criteria"] li')).toHaveCount(2);
  const left = view.locator('[data-part="blocked-by"] [data-ticket-chip]');
  await expect(left).toHaveCount(2);
  await expect(left.filter({ hasText: "tv/1" })).toContainText("building");
  await expect(left.filter({ hasText: "tv/2" })).toContainText("ready");
  await expect(view.locator('[data-part="blocks"] [data-ticket-chip="tv/4"]')).toBeVisible();
  await shoot(page, "ticket-view");
  await expectPrinciples(page);

  // Reload keeps the ticket.
  await page.reload();
  await expect(view.locator('[data-part="ticket-id"]')).toHaveText("tv/3");

  // A click on a blocker chip opens that ticket inside the page, and the chat pane stays.
  const chat = page.locator('[data-slot="chat"]');
  await expect(chat).toBeVisible();
  await page.evaluate(() => {
    (window as unknown as { kept: boolean }).kept = true;
  });
  await view.locator('[data-ticket-chip="tv/1"]').click();
  await expect(page).toHaveURL(/\/board\/tv%2F1$/);
  await expect(view.locator('[data-part="ticket-id"]')).toHaveText("tv/1");
  await expect(view.locator('[data-part="blocked-by"] [data-part="empty-slot"]')).toHaveText(
    "none",
  );
  expect(await page.evaluate(() => (window as unknown as { kept?: boolean }).kept)).toBe(true);
  await expect(chat).toBeVisible();

  // Back returns to the first ticket.
  await page.goBack();
  await expect(view.locator('[data-part="ticket-id"]')).toHaveText("tv/3");

  // A click on a cited card opens it on the map; Close goes back to the board.
  await view.locator('[data-card-link="checkout"]').click();
  await expect(page).toHaveURL(/\/map\/checkout$/);
  await page.goto("/board/tv%2F3");
  await view.locator('[data-part="ticket-close"]').click();
  await expect(page).toHaveURL(/\/board$/);
});

test("the rail stays in view while the wide pane scrolls, and a narrow pane keeps every control whole", async ({
  page,
}) => {
  await page.setViewportSize({ width: 800, height: 500 });
  planView(5, "A ticket with a tall wide pane");
  append({ type: "ticket_planned", id: "tv/5", title: "A ticket with a tall wide pane" });
  await page.goto("/board/tv%2F5");
  const rail = page.locator('[data-part="rail"]');
  await expect(rail).toBeVisible();
  await page.locator('[data-part="wide-pane"]').evaluate((el) => {
    el.style.minHeight = "3000px";
  });
  const before = await rail.boundingBox();
  await page.locator('[data-pane="left"]').evaluate((el) => {
    el.scrollTop = 600;
  });
  const after = await rail.boundingBox();
  // The rail moved up with the page only until it met the header, and then it stayed in view.
  expect(before?.y ?? 0).toBeGreaterThan(after?.y ?? 0);
  expect(after?.y ?? -1).toBeGreaterThanOrEqual(0);
  expect(after?.y ?? 9999).toBeLessThan(200);
  await expectPrinciples(page);
});

test("an address with an unknown ticket id shows the not-found page", async ({ page }) => {
  await page.goto("/board/nope%2F99");
  const view = page.locator('[data-view="ticket-notfound"]');
  await expect(view).toBeVisible();
  await expect(view).toContainText("nope/99");
  await shoot(page, "ticket-notfound");
  await expectPrinciples(page);
});

const DEAD_PID = 999999;

test("a plan card shows each of the five states, links to its subtree and stays four lines high at the minimum width", async ({
  page,
}) => {
  append(
    // creating: the plan runs and its process is alive.
    {
      type: "plan_started",
      plan: "plan-pc-creating",
      subtree: "pc-creating",
      pid: process.pid,
      stamp: stampOf,
    },
    { type: "plan_stepped", plan: "plan-pc-creating", step: "ticket writer" },
    // building: a ticket of the subtree is not done.
    {
      type: "plan_started",
      plan: "plan-pc-building",
      subtree: "pc-building",
      pid: DEAD_PID,
      stamp: stampOf,
    },
    {
      type: "ticket_planned",
      id: "pc-building/1",
      title: "Still to build",
      plan: "plan-pc-building",
    },
    {
      type: "ticket_planned",
      id: "pc-building/2",
      title: "Also to build",
      plan: "plan-pc-building",
    },
    { type: "plan_ended", plan: "plan-pc-building", how: "ok", reason: "the tickets are placed" },
    // final check: every ticket is done and the run has not ended.
    { type: "ticket_planned", id: "pc-final/1", title: "Merged ticket" },
    {
      type: "run_started",
      run: "pc-final-run",
      subtree: "pc-final",
      pid: process.pid,
      stamp: stampOf,
    },
    { type: "ticket_moved", id: "pc-final/1", to: "building" },
    { type: "ticket_moved", id: "pc-final/1", to: "merging" },
    { type: "ticket_moved", id: "pc-final/1", to: "done" },
    // done: the run ended finished.
    { type: "ticket_planned", id: "pc-done/1", title: "Merged ticket" },
    {
      type: "run_started",
      run: "pc-done-run",
      subtree: "pc-done",
      pid: process.pid,
      stamp: stampOf,
    },
    { type: "ticket_moved", id: "pc-done/1", to: "building" },
    { type: "ticket_moved", id: "pc-done/1", to: "merging" },
    { type: "ticket_moved", id: "pc-done/1", to: "done" },
    { type: "run_ended", run: "pc-done-run", how: "finished", reason: "every ticket merged" },
    // stopped: the plan ended on an open card.
    {
      type: "plan_started",
      plan: "plan-pc-stopped",
      subtree: "pc-stopped",
      pid: process.pid,
      stamp: stampOf,
    },
    {
      type: "plan_ended",
      plan: "plan-pc-stopped",
      how: "stopped",
      reason: "the scope has an open card #pc-open",
    },
    // stopped: a dead process with no end.
    {
      type: "plan_started",
      plan: "plan-pc-dead",
      subtree: "pc-dead",
      pid: DEAD_PID,
      stamp: stampOf,
    },
  );
  const card = (name: string) => page.locator(`[data-plan-card="${name}"]`);
  const states: Record<string, string> = {
    "pc-creating": "creating",
    "pc-building": "building",
    "pc-final": "final check",
    "pc-done": "done",
    "pc-stopped": "stopped",
    "pc-dead": "stopped",
  };
  await page.setViewportSize({ width: 1800, height: 900 });
  await page.goto("/board");
  for (const [name, state] of Object.entries(states)) {
    await expect(card(name)).toHaveAttribute("data-plan-state", state);
    await expect(card(name).locator('[data-part="plan-state"]')).toHaveText(state);
  }
  await expect(card("pc-creating").locator('[data-part="pulse"]')).toBeVisible();
  await expect(card("pc-creating").locator('[data-part="plan-detail"]')).toHaveText(
    "ticket writer",
  );
  await expect(card("pc-building").locator('[data-part="plan-detail"]')).toHaveText("2 tickets");
  await expect(card("pc-final").locator('[data-part="pulse"]')).toHaveCount(0);
  await expect(card("pc-stopped").locator('[data-part="plan-detail"]')).toContainText("#pc-open");
  await expect(card("pc-dead").locator('[data-part="plan-detail"]')).toContainText(
    "its process is gone with no end",
  );
  await expect(card("pc-building").locator('[data-part="plan-name"]')).toHaveAttribute(
    "href",
    "/map/pc-building",
  );
  await expect(page.locator("[data-plan-card]").first()).toBeVisible();
  await shoot(page, "plan-cards");

  // A running card holds a stop control that asks first; a done or stopped card holds none. The test
  // never confirms, because the plan's process id is the test's own.
  for (const name of ["pc-creating", "pc-building", "pc-final"]) {
    await expect(card(name).locator('[data-action="stop"]')).toBeVisible();
  }
  for (const name of ["pc-done", "pc-stopped", "pc-dead"]) {
    await expect(card(name).locator('[data-action="stop"]')).toHaveCount(0);
  }
  await card("pc-creating").locator('[data-action="stop"]').click();
  const stopConfirm = page.locator('[data-part="stop-confirm"]');
  await expect(stopConfirm).toContainText("Stop pc-creating?");
  await shoot(page, "stop-confirm");
  await stopConfirm.locator('[data-answer="keep"]').click();
  await expect(stopConfirm).toHaveCount(0);

  // The pane's minimum width: every card stays within four lines of its own text height.
  await page.setViewportSize({ width: 800, height: 900 });
  const tall = await page.locator("[data-plan-card]").evaluateAll((els) =>
    els.map((el) => {
      const line = Number.parseFloat(getComputedStyle(el).lineHeight) || 20;
      return (el as HTMLElement).offsetHeight / line;
    }),
  );
  for (const lines of tall) expect(lines).toBeLessThanOrEqual(4);
  await expectPrinciples(page);
});

// A ticket card keeps two rows at one small size. The tickets live in a subtree of their own.
// See #ui-board-ticket.
test("a ticket card keeps one small size, with the dot, the id and the icons on its first row", async ({
  page,
}) => {
  const stamp = { commit: "e2e" };
  const long =
    "A ticket with a three line title that goes on and on, so that the card has to cut it after two lines with an ellipsis and keep every word of it in the hover text of the card";
  append(
    { type: "plan_started", plan: "plan-tk", subtree: "tk", pid: process.pid, stamp },
    { type: "plan_ended", plan: "plan-tk", how: "ok" },
    { type: "ticket_planned", id: "tk/1", title: long, plan: "plan-tk" },
    { type: "ticket_planned", id: "tk/2", title: "Short", plan: "plan-tk" },
    { type: "ticket_planned", id: "tk/3", title: "Waits on the first", blocked_by: ["tk/1"] },
    { type: "ticket_planned", id: "tk/4", title: "Builds now", plan: "plan-tk" },
    { type: "ticket_moved", id: "tk/3", to: "blocked", reason: "waits on tk/1, not merged yet" },
    { type: "ticket_moved", id: "tk/4", to: "building" },
    { type: "run_started", run: "run-tk", subtree: "tk", pid: process.pid, stamp },
    {
      type: "session_started",
      session: "tk-live",
      pid: process.pid,
      log: "sessions/tk-live.jsonl",
      ticket: "tk/4",
    },
    build("tk/1", "tk-build"),
    {
      type: "pass_recorded",
      build: "tk-build",
      pass: 1,
      result: "red",
      class: "code",
      gate: { kind: "check", name: "lint" },
    },
  );
  await page.setViewportSize({ width: 800, height: 900 });
  await page.goto("/board");
  const card = (id: string) => ticket(page, id);
  await expect(card("tk/1")).toBeVisible();
  await expect(card("tk/1")).toHaveAttribute("title", new RegExp(long.slice(0, 40)));
  await expect(card("tk/1").locator('[data-part="ticket-title"]')).toHaveAttribute("title", long);
  const clamped = await card("tk/1")
    .locator('[data-part="ticket-title"]')
    .evaluate((el) => {
      const line = Number.parseFloat(getComputedStyle(el).lineHeight);
      return el.clientHeight <= line * 2 + 1 && el.scrollHeight > el.clientHeight;
    });
  expect(clamped).toBe(true);
  const heights = await Promise.all(
    ["tk/1", "tk/2"].map(async (id) => (await card(id).boundingBox())?.height),
  );
  expect(heights[0]).toBeDefined();
  expect(heights[0]).toBe(heights[1]);
  const first = (id: string, part: string) => card(id).locator(`[data-part="${part}"]`);
  await expect(first("tk/1", "ticket-retries")).toContainText("1");
  await expect(first("tk/1", "ticket-plan")).toBeVisible();
  await expect(first("tk/1", "ticket-trigger")).toBeVisible();
  await expect(first("tk/2", "ticket-trigger")).toBeVisible();
  await expect(first("tk/4", "ticket-trigger")).toHaveCount(0);
  await expect(first("tk/3", "ticket-blockers")).toContainText("1");
  await expect(first("tk/3", "ticket-reason")).toHaveCount(0);
  await expect(card("tk/3")).not.toContainText("not merged yet");
  await expect(card("tk/3")).toHaveAttribute("title", /not merged yet/);
  const order = await card("tk/4")
    .locator('[data-part="pulse"], [data-part="ticket-id"]')
    .evaluateAll((els) =>
      els.map((el) => `${el.getAttribute("data-part")}:${el.getBoundingClientRect().left}`),
    );
  expect(order[0]?.startsWith("pulse:")).toBe(true);
  expect(order[1]?.startsWith("ticket-id:")).toBe(true);
  expect(Number.parseFloat(order[0]?.split(":")[1] ?? "0")).toBeLessThan(
    Number.parseFloat(order[1]?.split(":")[1] ?? "0"),
  );
  await expectPrinciples(page);
  await shoot(page, "ticket-card");
  await first("tk/1", "ticket-plan").click();
  await expect(page.locator('[data-plan-card="tk"]')).toHaveAttribute("data-selected", "true");
  await first("tk/2", "ticket-trigger").click();
  await expect(column(page, "building").locator('[data-ticket="tk/2"]')).toBeVisible();
});

// The status line tests plan their own tickets, in a subtree that no other test reads.
// See #ui-board-status.
test("each state's status line has its own colour role, kept as a light and a dark screenshot", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1800, height: 1000 });
  const folder = join(MAP_DIR, "plans", "sl", "tickets");
  mkdirSync(folder, { recursive: true });
  const titles = ["Builds now", "Waits", "Capped", "Merged", "Ready"];
  for (const [index, title] of titles.entries()) {
    writeFileSync(join(folder, `${index + 1}-line.md`), BRIEF(title));
  }
  const ago = new Date(Date.now() - 3 * 3_600_000).toISOString();
  const planned = titles.map((title, index) => ({
    type: "ticket_planned",
    id: `sl/${index + 1}`,
    title,
    ...(index === 1 ? { blocked_by: ["sl/1"] } : {}),
  }));
  append(
    ...planned,
    { type: "ticket_moved", id: "sl/1", to: "building", at: ago },
    {
      type: "session_started",
      session: "sl-live",
      pid: process.pid,
      log: "sessions/sl-live.jsonl",
      ticket: "sl/1",
    },
    { type: "build_started", build: "sl-b1", id: "sl/1", pid: process.pid, cap: 5, stamp: stampOf },
    { type: "ticket_moved", id: "sl/2", to: "blocked", reason: "waits on sl/1", at: ago },
    { type: "ticket_moved", id: "sl/3", to: "building" },
    { type: "build_started", build: "sl-b3", id: "sl/3", pid: 1, cap: 5, stamp: stampOf },
    {
      type: "pass_recorded",
      build: "sl-b3",
      pass: 1,
      result: "red",
      gate: { kind: "check", name: "lint" },
      class: "code",
    },
    {
      type: "pass_recorded",
      build: "sl-b3",
      pass: 2,
      result: "red",
      gate: { kind: "grader", card: "ui-filter-order" },
      class: "judge",
    },
    { type: "build_ended", build: "sl-b3", result: "capped", reason: "cap", at: ago },
    { type: "ticket_moved", id: "sl/3", to: "ready", reason: "capped", at: ago },
    { type: "ticket_moved", id: "sl/4", to: "building" },
    { type: "ticket_moved", id: "sl/4", to: "merging" },
    { type: "ticket_merged", id: "sl/4", commit: "abcdef0123456", base: "b0", red: [] },
    { type: "ticket_moved", id: "sl/4", to: "done", at: ago },
  );
  const expected: [string, string, string][] = [
    ["sl/1", "building", "Building 1 - 1: implement"],
    ["sl/2", "blocked", "Blocked: waits on sl/1 (building)"],
    ["sl/3", "failed", "Failed at 1 - 2: grader gap on #ui-filter-order"],
    ["sl/4", "done", "Done: merged as abcdef0"],
    ["sl/5", "neutral", "Ready: waits to be built"],
  ];
  for (const [id, role, first] of expected) {
    await page.goto(`/board/${encodeURIComponent(id)}`);
    const line = page.locator('[data-part="status-line"]');
    await expect(line).toHaveAttribute("data-role", role);
    await expect(line.locator('[data-part="status-first"]')).toHaveText(first);
    expect(await line.innerText()).not.toMatch(/\b(build|pass)\b/i);
    if (role !== "neutral") {
      await expect(line.locator('[data-part="status-second"]')).toContainText("3 h");
      await expect(page.locator('[data-part="state-chip"]')).toContainText("3 h");
    }
    await expectPrinciples(page);
    await shoot(page, `status-line-${role}`);
  }
});

// The plan drawer tests use subtrees that no other test reads. See #ui-board-plan.
const PIPELINE_LOG = join(MAP_DIR, "pipeline.jsonl");
const pipeline = (...events: object[]) =>
  appendFileSync(PIPELINE_LOG, `${events.map((e) => JSON.stringify(e)).join("\n")}\n`);
const stepStarted = (run: string, stepId: string, step: string, at = new Date().toISOString()) => ({
  type: "step_started",
  run,
  stepId,
  step,
  at,
});
const stepEnded = (run: string, stepId: string) => ({
  type: "step_ended",
  run,
  stepId,
  at: new Date().toISOString(),
  wallMs: 1000,
  result: "ok",
  cost: { usd: 0, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } },
});
const sessionLine = (text: string, at: string) =>
  `${JSON.stringify({ at, line: JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text }] } }) })}\n`;
const sessionFile = (id: string, ...lines: string[]) => {
  mkdirSync(join(MAP_DIR, "sessions"), { recursive: true });
  writeFileSync(join(MAP_DIR, "sessions", `${id}.jsonl`), lines.join(""));
};
const planFiles = (subtree: string, spec: string, tickets: [number, string][]) => {
  const folder = join(MAP_DIR, "plans", subtree, "tickets");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(MAP_DIR, "plans", subtree, "spec.md"), spec);
  for (const [number, title] of tickets) {
    writeFileSync(join(folder, `${number}-pd.md`), BRIEF(title));
  }
};
const planCard = (page: Page, subtree: string) => page.locator(`[data-plan-card="${subtree}"]`);
const planDrawer = (page: Page) => page.locator('[data-part="plan-drawer"]');

test("a click on a plan card opens its drawer with both writers' logs, the spec, the tickets and the end", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1800, height: 1000 });
  const stamp = { commit: "e2e" };
  sessionFile("pd-spec", sessionLine("spec writer line", "2026-11-09T10:00:00.000Z"));
  sessionFile("pd-tix", sessionLine("ticket writer line", "2026-11-09T10:01:00.000Z"));
  pipeline(
    stepStarted("plan-pd", "pd-spec", "spec-writer"),
    stepEnded("plan-pd", "pd-spec"),
    stepStarted("plan-pd", "pd-tix", "ticket-writer"),
    stepEnded("plan-pd", "pd-tix"),
  );
  planFiles("pd", "The spec of the pd plan.", [[1, "A first plan ticket"]]);
  append(
    { type: "plan_started", plan: "plan-pd", subtree: "pd", pid: process.pid, stamp },
    { type: "ticket_planned", id: "pd/1", title: "A first plan ticket", plan: "plan-pd" },
    { type: "plan_ended", plan: "plan-pd", how: "ok", reason: "every check passed" },
  );
  await page.goto("/board");
  await planCard(page, "pd").locator('[data-part="plan-open"]').click();
  const drawerEl = planDrawer(page);
  await expect(drawerEl).toBeVisible();
  await expect(drawerEl.locator('[data-log="spec-writer"] [data-part="log-line"]')).toContainText(
    "spec writer line",
  );
  await expect(drawerEl.locator('[data-log="ticket-writer"] [data-part="log-line"]')).toContainText(
    "ticket writer line",
  );
  await expect(drawerEl.locator('[data-log="final-check"]')).toContainText("has not started");
  await expect(drawerEl.locator('[data-part="spec-text"]')).toHaveText("The spec of the pd plan.");
  await expect(drawerEl.locator('[data-plan-ticket="pd/1"] a')).toHaveAttribute(
    "href",
    "/board/pd%2F1",
  );
  await expect(drawerEl.locator('[data-part="plan-end"]')).toContainText("every check passed");
  await shoot(page, "plan-drawer");
  await page.setViewportSize({ width: 800, height: 900 });
  await expectPrinciples(page);
  // A click on a ticket of the list opens that ticket's view.
  await drawerEl.locator('[data-plan-ticket="pd/1"] a').click();
  await expect(page).toHaveURL(/\/board\/pd%2F1$/);
});

test("a plan still creating shows the ticket writer part as not started", async ({ page }) => {
  await page.setViewportSize({ width: 1800, height: 1000 });
  sessionFile("pc-spec", sessionLine("working on the spec", "2026-11-09T10:00:00.000Z"));
  pipeline(stepStarted("plan-pc", "pc-spec", "spec-writer"));
  append({
    type: "plan_started",
    plan: "plan-pc",
    subtree: "pc",
    pid: process.pid,
    stamp: { commit: "e2e" },
  });
  await page.goto("/board");
  await planCard(page, "pc").locator('[data-part="plan-open"]').click();
  await expect(planDrawer(page).locator('[data-log="ticket-writer"]')).toContainText(
    "The ticket writer has not started yet.",
  );
  await expect(planDrawer(page).locator('[data-part="spec-missing"]')).toBeVisible();
  await expect(planDrawer(page).locator('[data-part="plan-end-none"]')).toBeVisible();
  await shoot(page, "plan-drawer-creating");
  await page.setViewportSize({ width: 800, height: 900 });
  await expectPrinciples(page);
  append({ type: "plan_ended", plan: "plan-pc", how: "ok", reason: "test over" });
});

test("while the run is in its final check, the drawer shows the final held-out log and a new line appears without a reload", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1800, height: 1000 });
  const stamp = { commit: "e2e" };
  const run = `run-pf-${(Date.now() - 60_000).toString(36)}`;
  const logPath = join(MAP_DIR, "sessions", "pf-binder.jsonl");
  sessionFile("pf-binder", sessionLine("binder first", "2026-11-09T10:00:00.000Z"));
  pipeline(stepStarted("main-e2efinal", "pf-binder", "binder"));
  planFiles("pf", "The spec of pf.", [[1, "A merged ticket"]]);
  append(
    { type: "plan_started", plan: "plan-pf", subtree: "pf", pid: process.pid, stamp },
    { type: "ticket_planned", id: "pf/1", title: "A merged ticket", plan: "plan-pf" },
    { type: "ticket_moved", id: "pf/1", to: "building", reason: "t" },
    { type: "ticket_moved", id: "pf/1", to: "merging", reason: "t" },
    { type: "ticket_moved", id: "pf/1", to: "done", reason: "t" },
    { type: "plan_ended", plan: "plan-pf", how: "ok", reason: "every check passed" },
    { type: "run_started", run, subtree: "pf", pid: process.pid, stamp },
  );
  await page.goto("/board");
  await expect(planCard(page, "pf")).toHaveAttribute("data-plan-state", "final check");
  await planCard(page, "pf").locator('[data-part="plan-open"]').click();
  const lines = planDrawer(page).locator('[data-log="final-check"] [data-part="log-line"]');
  await expect(lines).toHaveCount(1);
  await page.evaluate(() => {
    (window as unknown as { kept: boolean }).kept = true;
  });
  appendFileSync(logPath, sessionLine("binder second", "2026-11-09T10:00:05.000Z"));
  await expect(lines).toHaveCount(2);
  await expect(lines.nth(1)).toContainText("binder second");
  expect(await page.evaluate(() => (window as unknown as { kept?: boolean }).kept)).toBe(true);
  await shoot(page, "plan-drawer-final-check");
  await page.setViewportSize({ width: 800, height: 900 });
  await expectPrinciples(page);
  append({
    type: "run_ended",
    run,
    how: "finished",
    reason: "test over",
    parked: [],
    waiting: [],
    unbuilt: [],
  });
});

test("the plan read answers without a token", async ({ request }) => {
  expect((await request.get("/api/plan/pd")).status()).toBe(200);
});

test("the root card of a subtree shows a planning marker while its plan creates, and the marker opens the plan drawer", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1800, height: 1000 });
  append(
    {
      type: "plan_started",
      plan: "plan-mk",
      subtree: "receipts",
      pid: process.pid,
      stamp: stampOf,
    },
    { type: "plan_stepped", plan: "plan-mk", step: "spec writer" },
  );
  await page.goto("/map/receipts");
  const marker = page.locator('[data-part="planning-marker"]');
  await expect(marker).toContainText("spec writer");
  await shoot(page, "planning-marker");
  // A card of another subtree has no marker.
  await page.goto("/map/checkout");
  await expect(page.locator('[data-part="hero"]')).toBeVisible();
  await expect(page.locator('[data-part="planning-marker"]')).toHaveCount(0);

  await page.goto("/map/receipts");
  await expect(marker).toBeVisible();
  await page.evaluate(() => {
    (window as unknown as { kept: boolean }).kept = true;
  });
  await marker.click();
  await expect(page.locator('[data-view="board"]')).toBeVisible();
  await expect(planDrawer(page)).toBeVisible();
  await expect(page.locator('[data-pane="right"]')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { kept?: boolean }).kept)).toBe(true);

  // The marker goes on the next live refresh after the plan ends, with no reload.
  await page.goto("/map/receipts");
  await expect(marker).toBeVisible();
  append({ type: "plan_ended", plan: "plan-mk", how: "ok", reason: "test over" });
  await expect(marker).toHaveCount(0);
});

// The pass boxes: a ticket with a pass that ran every step and a pass that stopped at lint.
// See #ui-board-pipeline.
const NO_COST = { usd: 0, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
const t = (second: number) => new Date(Date.UTC(2026, 10, 9, 11, 0, second)).toISOString();

function pipe(
  run: string,
  pass: number,
  name: string,
  id: string,
  from: number,
  to: number,
  more: object,
) {
  appendFileSync(
    PIPELINE_LOG,
    `${[
      { type: "step_started", run, stepId: id, step: name, pass, at: t(from) },
      {
        type: "step_ended",
        run,
        stepId: id,
        at: t(to),
        wallMs: (to - from) * 1000,
        cost: NO_COST,
        ...more,
      },
    ]
      .map((e) => JSON.stringify(e))
      .join("\n")}\n`,
  );
}

test("a pass draws its steps as boxes, parallel checks in one column, and a click shows why a box failed", async ({
  page,
}) => {
  mkdirSync(join(MAP_DIR, "checks"), { recursive: true });
  writeFileSync(join(MAP_DIR, "checks", "bx-test.log"), "(fail) a test that broke [3ms]\n1 fail\n");
  pipe("bx1", 3, "builder", "bx1-b3", 0, 10, { result: "ok" });
  pipe("bx1", 3, "check lint", "bx1-p3-lint", 11, 20, { result: "green" });
  pipe("bx1", 3, "check test", "bx1-p3-test", 12, 25, {
    result: "red",
    gate: "test",
    cause: "code",
    detail: "checks/bx-test.log",
  });
  pipe("bx1", 2, "builder", "bx1-b2", 30, 40, { result: "ok" });
  pipe("bx1", 2, "check lint", "bx1-p2-lint", 41, 50, {
    result: "red",
    gate: "lint",
    cause: "code",
  });
  pipe("bx1", 1, "builder", "bx1-b1", 60, 70, { result: "ok" });
  pipe("bx1", 1, "check lint", "bx1-p1-lint", 71, 80, { result: "green" });
  pipe("bx1", 1, "check test", "bx1-p1-test", 72, 85, { result: "green" });
  pipe("bx1", 1, "grader", "bx1-g1", 86, 100, { result: "ok" });
  pipe("bx1", 1, "reviewer", "bx1-r1", 101, 110, { result: "ok" });
  append(
    { type: "ticket_planned", id: "bx/1", title: "A ticket with three passes" },
    { type: "ticket_moved", id: "bx/1", to: "building" },
    build("bx/1", "bx1"),
    {
      type: "pass_recorded",
      build: "bx1",
      pass: 1,
      result: "red",
      gate: { kind: "grader", card: "ui-board-pipeline" },
      class: "judge",
      grade: {
        lines: [
          {
            id: "ui-board-pipeline",
            label: "ui-board-pipeline",
            score: 2,
            gap: "The boxes never draw.",
            pass: false,
          },
          { id: "scope", label: "scope", score: 5, gap: "", pass: true },
        ],
        missing: [],
        advice: [],
      },
      review: {
        findings: [
          {
            area: "tests",
            severity: "HIGH",
            file: "a.ts",
            line: 4,
            impact: "Weak test.",
            fix: "Add one.",
          },
        ],
      },
    },
    {
      type: "pass_recorded",
      build: "bx1",
      pass: 2,
      result: "red",
      gate: { kind: "check", name: "lint" },
      class: "code",
    },
    {
      type: "pass_recorded",
      build: "bx1",
      pass: 3,
      result: "red",
      gate: { kind: "check", name: "test" },
      class: "code",
    },
  );
  await page.setViewportSize({ width: 800, height: 900 });
  await page.goto(`/board/${encodeURIComponent("bx/1")}`);
  const tabs = page.locator('[data-part="pass-tab"]');
  const box = (name: string) => page.locator(`[data-part="box"][data-step="${name}"]`);
  // Pass 1 ran every step: the checks share a column and the grader sits to their right.
  await tabs.nth(0).click();
  const columns = page.locator('[data-part="box-column"]');
  await expect(columns).toHaveCount(4);
  await expect(columns.nth(1).locator('[data-part="box"]')).toHaveCount(2);
  await expect(columns.nth(2).locator('[data-part="box"]')).toHaveText([/grader/]);
  const lint = await box("check lint").boundingBox();
  const grader = await box("grader").boundingBox();
  expect((grader?.x ?? 0) > (lint?.x ?? 0) + (lint?.width ?? 0)).toBe(true);
  await expect(box("check test").locator('[data-part="box-wall"]')).toHaveText("13 s");
  // The grader box shows each card's score and comment.
  await box("grader").click();
  await expect(page.locator('[data-part="grade-line"]')).toHaveCount(2);
  await expect(page.locator('[data-part="grade-score"]').first()).toHaveText("2/5");
  await expect(page.locator('[data-part="grade-comment"]')).toHaveText("The boxes never draw.");
  await expect(page.locator('[data-part="step-gate"]')).toHaveText("grader on ui-board-pipeline");
  await box("reviewer").click();
  await expect(page.locator('[data-part="finding-severity"]')).toHaveText("HIGH");
  await shoot(page, "pass-boxes");
  await expectPrinciples(page);
  // Pass 2 stopped at lint: the later steps of pass 1 draw dashed.
  await tabs.nth(1).click();
  await expect(page.locator('[data-part="box"][data-dashed="true"]')).toHaveText([
    /check test/,
    /grader/,
    /reviewer/,
  ]);
  await expect(box("check lint")).toHaveAttribute("data-state", "failed");
  await shoot(page, "pass-boxes-stopped");
  await expectPrinciples(page);
  // A click on the red check box shows its gate and cause; pass 1 shows the failed test.
  await box("check lint").click();
  await expect(page.locator('[data-part="step-gate"]')).toHaveText("lint");
  await expect(page.locator('[data-part="step-cause"]')).toHaveText("code");
  await tabs.nth(2).click();
  await box("check test").click();
  await expect(page.locator('[data-part="failed-test"]')).toHaveText("a test that broke");
  await expect(page.locator('[data-part="step-gate"]')).toHaveText("test");
  await expectPrinciples(page);
});

test("a building ticket's view shows its live log above the tabs, and a new session line appears without a reload", async ({
  page,
}) => {
  const logPath = join(MAP_DIR, "sessions", "bx-live.jsonl");
  mkdirSync(join(MAP_DIR, "sessions"), { recursive: true });
  const stored = (text: string, at: string) =>
    `${JSON.stringify({ at, line: JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text }] } }) })}\n`;
  writeFileSync(logPath, stored("first line", "2026-11-09T10:00:00.000Z"));
  append(
    { type: "ticket_planned", id: "bx/2", title: "A ticket that builds live" },
    { type: "ticket_moved", id: "bx/2", to: "building" },
    build("bx/2", "bx2"),
    {
      type: "session_started",
      session: "bx-live",
      pid: process.pid,
      log: "sessions/bx-live.jsonl",
      ticket: "bx/2",
    },
  );
  await page.setViewportSize({ width: 800, height: 900 });
  await page.goto(`/board/${encodeURIComponent("bx/2")}`);
  const lines = page.locator('[data-part="live-log-line"]');
  await expect(lines).toHaveCount(1);
  const log = await page.locator('[data-part="live-log"]').boundingBox();
  const tabs = await page.locator('[data-part="pass-tabs"]').boundingBox();
  expect((log?.y ?? 0) < (tabs?.y ?? 0)).toBe(true);
  await page.evaluate(() => {
    (window as unknown as { kept: boolean }).kept = true;
  });
  appendFileSync(logPath, stored("second line", "2026-11-09T10:00:05.000Z"));
  await expect(lines).toHaveCount(2);
  expect(await page.evaluate(() => (window as unknown as { kept?: boolean }).kept)).toBe(true);
  await shoot(page, "ticket-live-log");
  await expectPrinciples(page);
});
