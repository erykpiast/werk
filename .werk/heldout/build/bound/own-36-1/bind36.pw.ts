// Held-out steps of build/36: a ticket's drawer on the board, driven in a real browser against this
// checkout's own server.
import { spawn, spawnSync } from "node:child_process";
import {
  appendFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";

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
const moved = (id: string, to: string, reason?: string) => ({
  type: "ticket_moved",
  id,
  to,
  ...(reason === undefined ? {} : { reason }),
});

function free(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const s = createServer();
    s.once("error", () => resolve(false));
    s.listen(port, "127.0.0.1", () => s.close(() => resolve(true)));
  });
}

type Running = { dir: string; map: string; url: string; stop: () => void };

/** Runs this checkout's command line in the project; throws when it refuses. */
function werk(dir: string, ...argv: string[]) {
  const r = spawnSync("bun", [main, ...argv], { cwd: dir, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`werk ${argv.join(" ")}: ${r.stderr}${r.stdout}`);
  return r.stdout;
}

/** A decided card: proposed, accepted, with a kill criterion, then decided. */
function decidedCard(dir: string, id: string, title: string) {
  werk(dir, "add", id, "--title", title, "--why", "w", "--who", "me", "--unchallenged", "none");
  werk(dir, "accept", id, "--actor", "you");
  werk(dir, "kill", id, "--form", "manual", "--text", "a manual test");
  werk(dir, "status", id, "decided");
}

/** A scratch project from the base; `prepare` fills it before the server starts. */
async function start(prepare: (dir: string, map: string) => void): Promise<Running> {
  const dir = mkdtempSync(join(tmpdir(), "werk-heldout-b36-"));
  cpSync(base, dir, { recursive: true });
  const map = join(dir, ".werk");
  mkdirSync(map, { recursive: true });
  prepare(dir, map);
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
        map,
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

const ticketFile = (map: string, n: number, text: string) => {
  const folder = join(map, "plans", "app", "tickets");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, `0${n}-thing.md`), text);
};

const BRIEF = `title: Rich ticket
cites: a,b
blocked_by: app/2
stories: 1
touches: alpha-module, beta-module

## What to build

Build the unmistakable widget text.

## Acceptance criteria

- [ ] The widget glows.
- [ ] The widget hums.

## Checks

- \`make test\`
- \`make lint\`
`;

const PLAIN = `title: Plain
cites:
blocked_by:
stories: 1
touches: gamma

## What to build

Plain.

## Acceptance criteria

- [ ] Works.

## Checks

- \`make test\`
`;

const LONG_TITLE = "The rich ticket with a full title that must show whole on the second line";
const stamp = { commit: "abc" };
const open = (page: Page, id: string) =>
  page.locator(`[data-ticket="${id}"] [data-part="ticket-open"]`).click();

/** A board of fifteen tickets, three in each column; app/1 is the rich ticket in ready. */
function richBoard(dir: string, map: string) {
  const versions: Record<string, number> = {};
  for (const [id, title] of [["a", "Card A"], ["b", "Card B"]] as const) {
    decidedCard(dir, id, title);
    // A card's version is the log line of its latest change: its decision, the last line so far.
    versions[id] = readFileSync(join(map, "log.jsonl"), "utf8").split("\n").filter(Boolean).length;
  }
  ticketFile(map, 1, BRIEF);
  const ev: object[] = [
    planned("app/1", LONG_TITLE, { blocked_by: ["app/2"], cards: versions }),
    planned("app/2", "The blocking ticket"),
    planned("app/3", "Another ready ticket"),
  ];
  for (const n of [4, 5, 6]) {
    ev.push(planned(`app/${n}`, `Blocked ${n}`), moved(`app/${n}`, "blocked", "waits"));
  }
  for (const n of [7, 8, 9]) ev.push(planned(`app/${n}`, `Building ${n}`), moved(`app/${n}`, "building"));
  for (const n of [10, 11, 12]) {
    ev.push(
      planned(`app/${n}`, `Merging ${n}`),
      moved(`app/${n}`, "building"),
      moved(`app/${n}`, "merging"),
    );
  }
  for (const n of [13, 14, 15]) {
    ev.push(
      planned(`app/${n}`, `Done ${n}`),
      moved(`app/${n}`, "building"),
      moved(`app/${n}`, "merging"),
      moved(`app/${n}`, "done"),
    );
  }
  // Two counted red passes of one build of app/1: two retries spent.
  ev.push(
    { type: "build_started", id: "app/1", build: "b1", pid: 999999, cap: 3, stamp },
    { type: "pass_recorded", build: "b1", pass: 1, result: "red", class: "code" },
    { type: "pass_recorded", build: "b1", pass: 2, result: "red", class: "code" },
  );
  writeFileSync(join(map, "board.jsonl"), lines(ev));
}

test("36.1 a ticket's drawer shows its brief and relations", async ({ page }) => {
  const s = await start(richBoard);
  try {
    await page.goto(`${s.url}/board`);
    await expect(page.locator('[data-ticket="app/1"]')).toBeVisible({ timeout: 20000 });
    await expect(page.locator('[data-column="ready"] [data-ticket]')).toHaveCount(3);
    await open(page, "app/1");
    const drawer = page.locator('[data-part="drawer"]');
    await expect(drawer).toBeVisible();
    // The drawer is under the board.
    const boardBox = await page.locator('[data-view="board"]').boundingBox();
    const drawerBox = await drawer.boundingBox();
    expect(drawerBox?.y).toBeGreaterThan((boardBox?.y ?? 0) + (boardBox?.height ?? 0) - 1);
    // Header: id on the first line, the full title on the second.
    const id = page.locator('[data-part="drawer-id"]');
    const title = page.locator('[data-part="drawer-title"]');
    await expect(id).toHaveText("app/1");
    await expect(title).toHaveText(LONG_TITLE);
    const idBox = await id.boundingBox();
    const titleBox = await title.boundingBox();
    expect((titleBox?.y ?? 0) >= (idBox?.y ?? 0) + (idBox?.height ?? 0) - 1).toBe(true);
    // Main column: the brief.
    await expect(drawer).toContainText("What to build");
    await expect(drawer).toContainText("Build the unmistakable widget text.");
    await expect(drawer).toContainText("Acceptance criteria");
    await expect(drawer).toContainText("The widget glows.");
    await expect(drawer).toContainText("The widget hums.");
    // Sidebar.
    const side = page.locator('[data-part="sidebar"]');
    await expect(side.locator("[data-card-link]")).toHaveCount(2);
    await expect(side.locator('[data-card-link="a"]')).toBeVisible();
    await expect(side.locator('[data-card-link="b"]')).toBeVisible();
    await expect(side.locator('[data-part="blockers"]')).toContainText("app/2");
    await expect(side.locator('[data-part="retries"]')).toContainText("2");
    await expect(side.locator('[data-part="touches"]')).toContainText("alpha-module");
    await expect(side.locator('[data-part="touches"]')).toContainText("beta-module");
    await expect(side.locator('[data-part="checks"]')).toContainText("make test");
    await expect(side.locator('[data-part="checks"]')).toContainText("make lint");
    // The main column does not hold the sidebar's content, and the sidebar is beside it.
    const mainBox = await page.locator('[data-part="brief"]').boundingBox();
    const sideBox = await side.boundingBox();
    expect((sideBox?.x ?? 0) >= (mainBox?.x ?? 0) + (mainBox?.width ?? 0) - 1).toBe(true);
    // Each column now shows two cards and scrolls.
    for (const name of ["blocked", "ready", "building", "merging", "done"]) {
      const info = await page.locator(`[data-column="${name}"] ul`).evaluate((ul) => {
        const box = ul.getBoundingClientRect();
        const whole = [...ul.children].filter((li) => {
          const r = li.getBoundingClientRect();
          // Shown: the card starts inside the column's visible height.
          return r.top >= box.top - 1 && r.top < box.bottom - 4;
        }).length;
        return { whole, scrolls: ul.scrollHeight > ul.clientHeight, y: getComputedStyle(ul).overflowY };
      });
      expect(info, name).toMatchObject({ whole: 2, scrolls: true });
      expect(["auto", "scroll"]).toContain(info.y);
    }
    // A cited card opens the map on that card.
    await side.locator('[data-card-link="a"]').click();
    await expect(page).toHaveURL(/\/map\/a$/);
    await expect(page.locator('[data-slot="view"]')).toContainText("Card A", { timeout: 20000 });
    await expect(page.locator('[data-view="board"]')).toHaveCount(0);
  } finally {
    s.stop();
  }
});

const eventLine = (at: string, event: object) => JSON.stringify({ at, line: JSON.stringify(event) });
const sessionLine = (at: string, text: string) =>
  eventLine(at, { type: "assistant", message: { content: [{ type: "text", text }] } });

test("36.2 a building ticket's drawer shows its log live", async ({ page }) => {
  const s = await start((_dir, map) => {
    ticketFile(map, 1, PLAIN);
    writeFileSync(
      join(map, "board.jsonl"),
      lines([
        planned("app/1", "Building one"),
        moved("app/1", "building"),
        { type: "session_started", session: "s1", pid: 999999, log: "sessions/s1.jsonl", ticket: "app/1" },
      ]),
    );
    mkdirSync(join(map, "sessions"), { recursive: true });
    writeFileSync(
      join(map, "sessions", "s1.jsonl"),
      `${[
        sessionLine("2026-01-02T03:04:05.000Z", "first words"),
        eventLine("2026-01-02T03:04:06.000Z", {
          type: "werk_overseer",
          act: "nudge",
          reason: "stuck on a loop",
        }),
      ].join("\n")}\n`,
    );
  });
  try {
    await page.goto(`${s.url}/board`);
    await expect(page.locator('[data-ticket="app/1"]')).toBeVisible({ timeout: 20000 });
    await open(page, "app/1");
    const log = page.locator('[data-part="drawer-log"]');
    await expect(log).toBeVisible();
    const rows = log.locator('[data-part="log-line"]');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText("first words");
    await expect(rows.nth(0)).toContainText("2026-01-02T03:04:05.000Z");
    await expect(rows.nth(1)).toContainText("2026-01-02T03:04:06.000Z");
    await expect(rows.nth(1)).toContainText("overseer");
    await expect(log.locator('[data-overseer="true"]')).toHaveCount(1);
    // The log is above the brief.
    const logBox = await log.boundingBox();
    const briefBox = await page.locator('[data-part="brief"]').boundingBox();
    expect((briefBox?.y ?? 0) >= (logBox?.y ?? 0) + (logBox?.height ?? 0) - 1).toBe(true);
    // A new event while the drawer stays open.
    appendFileSync(
      join(s.map, "sessions", "s1.jsonl"),
      `${sessionLine("2026-01-02T03:04:07.000Z", "brand new words")}\n`,
    );
    await expect(rows).toHaveCount(3, { timeout: 20000 });
    await expect(rows.nth(2)).toContainText("brand new words");
    await expect(rows.nth(2)).toContainText("2026-01-02T03:04:07.000Z");
    // The ticket leaves building.
    appendFileSync(join(s.map, "board.jsonl"), lines([moved("app/1", "merging")]));
    await expect(page.locator('[data-column="merging"] [data-ticket="app/1"]')).toBeVisible({
      timeout: 20000,
    });
    await expect(page.locator('[data-part="drawer-log"]')).toHaveCount(0, { timeout: 20000 });
    await expect(page.locator('[data-part="drawer"]')).toBeVisible();
  } finally {
    s.stop();
  }
});

const decision = (ticket: string, build: string) => ({
  type: "decision_recorded",
  id: ticket,
  build,
  question: "Which store?",
  options: [{ label: "file", why: "simple" }, { label: "db", why: "heavy" }],
  chosen: 0,
  rule: "The store is a file",
  why: "simple wins",
  review: "when it grows",
  refines: "a",
  basis: [{ card: "a", why: "needs a store" }],
});

test("36.3 the Decisions section reports what the builds gave the map", async ({ page }) => {
  const s = await start((dir, map) => {
    decidedCard(dir, "a", "Card A");
    decidedCard(dir, "b", "Card B");
    werk(dir, "add", "dc1", "--title", "The store is a file", "--why", "simple", "--parent", "a");
    for (const n of [1, 2, 3]) ticketFile(map, n, PLAIN);
    appendFileSync(
      join(map, "log.jsonl"),
      lines([{ type: "obligation_opened", id: "ob2", build: "b2", ticket: "app/2", cards: ["a", "b"] }]),
    );
    werk(dir, "followed", "ob2", "--cards", "a,b");
    writeFileSync(
      join(map, "board.jsonl"),
      lines([
        planned("app/1", "Ticket A"),
        planned("app/2", "Ticket B"),
        planned("app/3", "Ticket C"),
        { type: "build_started", id: "app/1", build: "b1", pid: 999999, cap: 3, stamp },
        decision("app/1", "b1"),
        { type: "decision_proposed", id: "app/1 d1", card: "dc1" },
        { type: "build_started", id: "app/2", build: "b2", pid: 999998, cap: 3, stamp },
      ]),
    );
  });
  try {
    await page.goto(`${s.url}/board`);
    await expect(page.locator('[data-ticket="app/3"]')).toBeVisible({ timeout: 20000 });
    const decisions = page.locator('[data-part="decisions"]');
    await open(page, "app/1");
    await expect(page.locator('[data-ticket-open="app/1"]')).toBeVisible();
    const card = decisions.locator('[data-decision-card="dc1"]');
    await expect(card).toBeVisible();
    await expect(card).toContainText("The store is a file");
    await expect(card).toContainText("proposal");
    await open(page, "app/2");
    await expect(page.locator('[data-ticket-open="app/2"]')).toBeVisible();
    await expect(decisions).toContainText("No new card");
    await expect(decisions.locator('[data-card-link="a"]')).toBeVisible();
    await expect(decisions.locator('[data-card-link="b"]')).toBeVisible();
    await open(page, "app/3");
    await expect(page.locator('[data-ticket-open="app/3"]')).toBeVisible();
    await expect(page.locator('[data-part="brief"]')).toBeVisible();
    await expect(decisions).toHaveCount(0);
  } finally {
    s.stop();
  }
});

const oneTicket = (_dir: string, map: string) => {
  ticketFile(map, 1, PLAIN);
  writeFileSync(join(map, "board.jsonl"), lines([planned("app/1", "Only ticket")]));
};

const archived = (map: string) =>
  readFileSync(join(map, "board.jsonl"), "utf8").includes('"ticket_archived"');

test("36.4 Archive needs the server's token", async ({ page }) => {
  const s = await start(oneTicket);
  try {
    // The page is served without the token's meta tag.
    await page.route(/\/board$/, async (route) => {
      const res = await route.fetch();
      const html = (await res.text()).replace(/<meta name="werk-token"[^>]*>/, "");
      expect(html).not.toContain("werk-token");
      await route.fulfill({ response: res, body: html });
    });
    await page.goto(`${s.url}/board`);
    expect(await page.locator('meta[name="werk-token"]').count()).toBe(0);
    await expect(page.locator('[data-ticket="app/1"]')).toBeVisible({ timeout: 20000 });
    await open(page, "app/1");
    await page.locator('[data-part="archive"]').click();
    await expect(page.locator('[data-part="archive-error"]')).toBeVisible({ timeout: 20000 });
    await expect(page.locator('[data-ticket="app/1"]')).toBeVisible();
    expect(archived(s.map)).toBe(false);
    const board = await (await fetch(`${s.url}/api/board`)).json();
    expect(JSON.stringify(board)).toContain("app/1");
  } finally {
    s.stop();
  }
});

test("36.5 When I press Archive the ticket leaves the board", async ({ page }) => {
  const s = await start(oneTicket);
  try {
    await page.goto(`${s.url}/board`);
    await expect(page.locator('meta[name="werk-token"]')).toHaveCount(1);
    expect(await page.locator('meta[name="werk-token"]').getAttribute("content")).not.toBe("");
    await expect(page.locator('[data-ticket="app/1"]')).toBeVisible({ timeout: 20000 });
    await open(page, "app/1");
    await page.locator('[data-part="archive"]').click();
    await expect(page.locator('[data-ticket="app/1"]')).toHaveCount(0, { timeout: 20000 });
    expect(archived(s.map)).toBe(true);
  } finally {
    s.stop();
  }
});

test("36.6 a folded sidebar stays folded", async ({ page }) => {
  const s = await start(richBoard);
  try {
    await page.goto(`${s.url}/board`);
    await expect(page.locator('[data-ticket="app/1"]')).toBeVisible({ timeout: 20000 });
    await open(page, "app/1");
    await expect(page.locator('[data-part="sidebar"]')).toBeVisible();
    await page.locator('[data-part="sidebar-fold"]').click();
    await expect(page.locator('[data-part="rail"]')).toBeVisible();
    await expect(page.locator('[data-part="sidebar"]')).toHaveCount(0);
    await page.reload();
    await expect(page.locator('[data-ticket="app/1"]')).toBeVisible({ timeout: 20000 });
    await open(page, "app/1");
    await expect(page.locator('[data-ticket-open="app/1"]')).toBeVisible();
    await expect(page.locator('[data-part="rail"]')).toBeVisible();
    await expect(page.locator('[data-part="sidebar"]')).toHaveCount(0);
  } finally {
    s.stop();
  }
});
