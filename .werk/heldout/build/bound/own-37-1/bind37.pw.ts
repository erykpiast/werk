// Held-out steps of build/37: Resume and Restart… of a subtree, on its map card and on the board
// line, in a real browser against this checkout's own server.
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
const root = join(import.meta.dirname, "..");
const main = join(root, "server", "cli", "main.ts");
const fakeBin = join(root, "test", "fake-bin");
const first = Number(process.env.WERK_PORT_FIRST);
const last = Number(process.env.WERK_PORT_LAST);
const DEAD = 2147483646;
const stamp = { commit: "abc" };

const lines = (events: object[]) => `${events.map((e) => JSON.stringify(e)).join("\n")}\n`;
const planned = (id: string, title: string) => ({ type: "ticket_planned", id, title });
const moved = (id: string, to: string, reason?: string) => ({
  type: "ticket_moved",
  id,
  to,
  ...(reason === undefined ? {} : { reason }),
});
const stoppedRun = (run: string, subtree: string, reason: string) => [
  { type: "run_started", run, subtree, pid: DEAD, stamp },
  { type: "run_ended", run, how: "stopped", reason },
];

function free(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const s = createServer();
    s.once("error", () => resolve(false));
    s.listen(port, "127.0.0.1", () => s.close(() => resolve(true)));
  });
}

type Running = { dir: string; map: string; url: string; stop: () => void };

function cleanEnv(extra: Record<string, string> = {}): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined && k !== "WERK_ROLE" && k !== "WERK_DEV" && !k.startsWith("npm_")) env[k] = v;
  }
  return Object.assign(env, extra);
}

function werk(dir: string, ...argv: string[]) {
  const r = spawnSync("bun", [main, ...argv], { cwd: dir, encoding: "utf8", env: cleanEnv() });
  if (r.status !== 0) throw new Error(`werk ${argv.join(" ")}: ${r.stderr}${r.stdout}`);
  return r.stdout;
}

function card(dir: string, id: string, title: string, parent?: string) {
  werk(
    dir,
    "add",
    id,
    "--title",
    title,
    "--why",
    "w",
    "--who",
    "me",
    "--unchallenged",
    "none",
    ...(parent === undefined ? [] : ["--parent", parent]),
  );
  werk(dir, "accept", id, "--actor", "you");
}

type Opts = { env?: Record<string, string>; prepare: (dir: string, map: string) => void };

async function start(opts: Opts): Promise<Running> {
  const dir = mkdtempSync(join(tmpdir(), "werk-heldout-b37-"));
  cpSync(base, dir, { recursive: true });
  const map = join(dir, ".werk");
  mkdirSync(map, { recursive: true });
  opts.prepare(dir, map);
  const offset = Math.floor(Math.random() * (last - first + 1));
  for (let i = 0; i <= last - first; i++) {
    const port = first + ((offset + i) % (last - first + 1));
    if (!(await free(port))) continue;
    const proc = spawn("bun", [main, "serve", "--dev", "--port", String(port)], {
      cwd: dir,
      stdio: "ignore",
      env: cleanEnv(opts.env),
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
          // Stop any run the server started: each run is a detached process group.
          try {
            for (const e of boardEvents(map)) {
              if (e.type === "run_started" && e.pid !== DEAD && e.pid !== process.pid) {
                try {
                  process.kill(-e.pid, "SIGKILL");
                } catch {}
                try {
                  process.kill(e.pid, "SIGKILL");
                } catch {}
              }
            }
          } catch {}
          proc.kill();
          rmSync(dir, { recursive: true, force: true });
        },
      };
    }
    proc.kill();
  }
  throw new Error("no server started");
}

const boardEvents = (map: string) =>
  readFileSync(join(map, "board.jsonl"), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Record<string, any>);
const append = (map: string, ...events: object[]) =>
  appendFileSync(join(map, "board.jsonl"), lines(events));

/** Cards Billing > Invoices, and Invoices with tickets 3, 4 and 5 in ready, blocked and building. */
function stoppedBoard(dir: string, map: string, extra: object[] = []) {
  card(dir, "Billing", "Billing");
  card(dir, "Invoices", "Invoices", "Billing");
  writeFileSync(
    join(map, "board.jsonl"),
    lines([
      planned("Invoices/3", "Third ticket"),
      planned("Invoices/4", "Fourth ticket"),
      moved("Invoices/4", "blocked", "waits on Invoices/3"),
      planned("Invoices/5", "Fifth ticket"),
      moved("Invoices/5", "building"),
      ...stoppedRun("r1", "Invoices", "stopped by SIGINT"),
      ...extra,
    ]),
  );
}

const hero = (page: Page) => page.locator('[data-part="subtree-run"][data-where="hero"]');
const line = (page: Page) => page.locator('[data-subtree-line="Invoices"]');

test("37.1 a stopped subtree offers Resume and Restart on its card and on the board", async ({
  page,
}) => {
  const s = await start({ prepare: (d, m) => stoppedBoard(d, m) });
  try {
    await page.setViewportSize({ width: 1800, height: 900 });
    await page.goto(`${s.url}/map/Invoices`);
    const h = hero(page);
    await expect(h).toBeVisible({ timeout: 30000 });
    const resume = h.locator('[data-action="resume"]');
    const restart = h.locator('[data-action="restart"]');
    await expect(resume).toBeEnabled();
    await expect(resume).toHaveText("Resume");
    await expect(restart).toBeEnabled();
    await expect(restart).toHaveText("Restart…");
    // Resume is the default action: it comes first and has the primary look, Restart… does not.
    const order = await h.locator("button").allTextContents();
    expect(order.indexOf("Resume")).toBeLessThan(order.indexOf("Restart…"));
    const cls = async (l: typeof resume) => (await l.getAttribute("class")) ?? "";
    expect(await cls(resume)).not.toEqual(await cls(restart));
    const link = h.locator('[data-part="board-link"]');
    await expect(link).toHaveAttribute("href", "/board");
    await link.click();
    await expect(page).toHaveURL(/\/board$/);
    const l = line(page);
    await expect(l).toBeVisible({ timeout: 20000 });
    await expect(l).toContainText("Invoices");
    await expect(l.locator('[data-part="run-state"]')).toContainText("stopped");
    await expect(l.locator('[data-part="run-state"]')).toContainText("stopped by SIGINT");
    await expect(l.locator('[data-action="resume"]')).toBeEnabled();
    await expect(l.locator('[data-action="restart"]')).toBeEnabled();
    await expect(l.locator('[data-action="restart"]')).toHaveText("Restart…");
    await expect(l.locator('[data-part="digest-link"]')).toHaveCount(0);
    await expect(l.getByRole("link")).toHaveCount(0);
  } finally {
    s.stop();
  }
});

test("37.2 Resume starts a run and the controls disable while it runs", async ({ page }) => {
  const TICKET = `title: Thing ticket
cites:
blocked_by:
stories: 1
touches: thing

## What to build

Make ok.txt exist.

## Acceptance criteria

- [ ] ok.txt exists.

## Checks

- \`make test\`
`;
  const work = mkdtempSync(join(tmpdir(), "werk-heldout-b37t-"));
  const target = join(work, "target");
  mkdirSync(target);
  const git = (...a: string[]) =>
    spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...a], {
      cwd: target,
      encoding: "utf8",
    });
  git("init", "--quiet", "-b", "main");
  // The check sleeps, so the run stays in progress while the test looks.
  writeFileSync(join(target, "Makefile"), "test:\n\t@sleep 40; test -f ok.txt\n");
  git("add", "-A");
  git("commit", "--quiet", "-m", "base");
  const script = join(work, "script.json");
  writeFileSync(
    script,
    JSON.stringify({
      roles: {
        builder: {
          replies: [
            [
              { edit: { path: "ok.txt", content: "yes\n" } },
              { event: { type: "result", total_cost_usd: 0.1, usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } },
            ],
          ],
        },
      },
    }),
  );
  const s = await start({
    env: { PATH: `${fakeBin}:${process.env.PATH}`, WERK_AGENT_SCRIPT: script, WERK_GIT_PAUSE_MS: "1" },
    prepare: (dir, map) => {
      card(dir, "Billing", "Billing");
      card(dir, "Invoices", "Invoices", "Billing");
      const tickets = join(map, "plans", "Invoices", "tickets");
      mkdirSync(tickets, { recursive: true });
      writeFileSync(join(tickets, "03-thing.md"), TICKET);
      writeFileSync(join(tickets, "04-thing.md"), TICKET);
      writeFileSync(
        join(map, "plans", "Invoices", "spec.md"),
        "## User stories\n\n1. As a person, I want the thing\n",
      );
      writeFileSync(
        join(map, "board.jsonl"),
        lines([
          planned("Invoices/3", "Third ticket"),
          planned("Invoices/4", "Fourth ticket"),
          ...stoppedRun("r1", "Invoices", "stopped by SIGINT"),
        ]),
      );
      werk(dir, "target", target);
    },
  });
  try {
    await page.setViewportSize({ width: 1800, height: 900 });
    const ids = async () =>
      ((await (await fetch(`${s.url}/api/board`)).json()) as { tickets: { id: string }[] }).tickets
        .map((t) => t.id)
        .sort();
    const before = await ids();
    await page.goto(`${s.url}/board`);
    const l = line(page);
    await expect(l.locator('[data-action="resume"]')).toBeEnabled({ timeout: 30000 });
    await l.locator('[data-action="resume"]').click();
    await expect(l.locator('[data-part="run-state"]')).toContainText("A run is in progress", {
      timeout: 30000,
    });
    await expect(l.locator('[data-action="resume"]')).toBeVisible();
    await expect(l.locator('[data-action="resume"]')).toBeDisabled();
    await expect(l.locator('[data-action="restart"]')).toBeVisible();
    await expect(l.locator('[data-action="restart"]')).toBeDisabled();
    await page.goto(`${s.url}/map/Invoices`);
    const h = hero(page);
    await expect(h.locator('[data-part="run-state"]')).toContainText("A run is in progress", {
      timeout: 30000,
    });
    await expect(h.locator('[data-action="resume"]')).toBeDisabled();
    await expect(h.locator('[data-action="restart"]')).toBeDisabled();
    expect(await ids()).toEqual(before);
  } finally {
    s.stop();
    rmSync(work, { recursive: true, force: true });
  }
});

test("37.3 Restart… lists what it ends before anything changes", async ({ page }) => {
  const s = await start({
    prepare: (d, m) => {
      card(d, "Billing", "Billing");
      card(d, "Invoices", "Invoices", "Billing");
      writeFileSync(
        join(m, "board.jsonl"),
        lines([
          planned("Invoices/2", "Second ticket"),
          moved("Invoices/2", "building"),
          moved("Invoices/2", "merging"),
          moved("Invoices/2", "done"),
          planned("Invoices/3", "Third ticket"),
          moved("Invoices/3", "building"),
          planned("Invoices/4", "Fourth ticket"),
          { type: "build_started", id: "Invoices/3", build: "b1", pid: process.pid, cap: 3, stamp },
          ...stoppedRun("r1", "Invoices", "stopped by SIGINT"),
        ]),
      );
    },
  });
  try {
    await page.setViewportSize({ width: 1800, height: 900 });
    await page.goto(`${s.url}/board`);
    const l = line(page);
    await expect(l.locator('[data-action="restart"]')).toBeEnabled({ timeout: 30000 });
    const eventsBefore = boardEvents(s.map).length;
    await l.locator('[data-action="restart"]').click();
    const confirm = page.locator('[data-part="restart-confirm"]');
    await expect(confirm).toBeVisible();
    await expect(confirm).toContainText("cancels every running build and keeps its branch");
    await expect(confirm).toContainText("archives every unfinished ticket");
    await expect(confirm).toContainText("keeps the done ones");
    await expect(confirm).toContainText("places the tickets again and runs");
    const builds = confirm.locator('[data-end="build"]');
    await expect(builds).toHaveCount(1);
    await expect(builds.first()).toContainText("Invoices/3");
    const tickets = confirm.locator('[data-end="ticket"]');
    await expect(tickets).toHaveCount(2);
    const text = await tickets.allTextContents();
    expect(text.some((t) => t.includes("Invoices/3"))).toBe(true);
    expect(text.some((t) => t.includes("Invoices/4"))).toBe(true);
    expect(text.some((t) => t.includes("Invoices/2"))).toBe(false);
    expect(await builds.allTextContents()).not.toContain("Invoices/2");
    await expect(confirm.locator('[data-end="done"]')).not.toContainText("Invoices/2");
    await confirm.locator('[data-answer="cancel"]').click();
    await expect(confirm).toHaveCount(0);
    const col = (c: string, id: string) =>
      page.locator(`[data-column="${c}"] [data-ticket="${id}"]`);
    await expect(col("building", "Invoices/3")).toHaveCount(1);
    await expect(col("ready", "Invoices/4")).toHaveCount(1);
    await expect(col("done", "Invoices/2")).toHaveCount(1);
    expect(boardEvents(s.map).length).toBe(eventsBefore);
    expect(boardEvents(s.map).filter((e) => e.type === "run_started")).toHaveLength(1);
  } finally {
    s.stop();
  }
});

test("37.4 under a running parent both controls are disabled and name the parent's run", async ({
  page,
}) => {
  const s = await start({
    prepare: (d, m) =>
      stoppedBoard(d, m, [{ type: "run_started", run: "pr1", subtree: "Billing", pid: process.pid, stamp }]),
  });
  try {
    await page.setViewportSize({ width: 1800, height: 900 });
    await page.goto(`${s.url}/board`);
    const l = line(page);
    await expect(l.locator('[data-part="blocked-by"]')).toBeVisible({ timeout: 30000 });
    await expect(l.locator('[data-action="resume"]')).toBeVisible();
    await expect(l.locator('[data-action="resume"]')).toBeDisabled();
    await expect(l.locator('[data-action="restart"]')).toBeVisible();
    await expect(l.locator('[data-action="restart"]')).toBeDisabled();
    await expect(l.locator('[data-part="blocked-by"]')).toContainText("Blocked by the run on Billing");
    await expect(l.locator('[data-part="blocked-by"] a')).toHaveAttribute("href", "/map/Billing");
    await page.goto(`${s.url}/map/Invoices`);
    const h = hero(page);
    await expect(h.locator('[data-part="blocked-by"]')).toBeVisible({ timeout: 30000 });
    await expect(h.locator('[data-action="resume"]')).toBeDisabled();
    await expect(h.locator('[data-action="restart"]')).toBeDisabled();
    await expect(h.locator('[data-part="blocked-by"]')).toContainText("Blocked by the run on Billing");
    await expect(h.locator('[data-part="blocked-by"] a')).toHaveAttribute("href", "/map/Billing");
    // The Billing run ends.
    append(s.map, { type: "run_ended", run: "pr1", how: "stopped", reason: "test over" });
    await expect(h.locator('[data-part="blocked-by"]')).toHaveCount(0, { timeout: 20000 });
    await expect(h.locator('[data-action="resume"]')).toBeEnabled();
    await expect(h.locator('[data-action="restart"]')).toBeEnabled();
    await page.goto(`${s.url}/board`);
    await expect(line(page).locator('[data-action="resume"]')).toBeEnabled({ timeout: 20000 });
    await expect(line(page).locator('[data-action="restart"]')).toBeEnabled();
  } finally {
    s.stop();
  }
});

test("37.5 a Resume request without the token is refused", async ({ page }) => {
  const s = await start({ prepare: (d, m) => stoppedBoard(d, m) });
  try {
    const eventsBefore = boardEvents(s.map).length;
    const res = await fetch(`${s.url}/api/subtree-resume/Invoices`, { method: "POST" });
    expect([401, 403]).toContain(res.status);
    await new Promise((r) => setTimeout(r, 1500));
    expect(boardEvents(s.map).length).toBe(eventsBefore);
    expect(boardEvents(s.map).filter((e) => e.type === "run_started")).toHaveLength(1);
    await page.setViewportSize({ width: 1800, height: 900 });
    await page.goto(`${s.url}/board`);
    const l = line(page);
    await expect(l.locator('[data-part="run-state"]')).toContainText("stopped", { timeout: 30000 });
    await expect(l.locator('[data-action="resume"]')).toBeEnabled();
  } finally {
    s.stop();
  }
});
