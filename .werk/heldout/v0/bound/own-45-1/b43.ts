// v0/43 steps: the board view in a real browser, on a copy of the base project, served by the checkout's own core.
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Page } from "@playwright/test";

const root = process.env.WERK_ROOT as string;
const here = process.env.WERK_HERE as string;
const work = process.env.WERK_WORK as string;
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
const corePid = (): number | undefined => {
  try {
    const m = /"pid":(\d+)/.exec(readFileSync(join(work, ".werk", "core.json"), "utf8"));
    return m ? Number(m[1]) : undefined;
  } catch {
    return undefined;
  }
};
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const killCore = async (): Promise<void> => {
  const pid = corePid();
  if (pid === undefined) return;
  try {
    process.kill(pid, "SIGTERM");
  } catch {}
  for (let i = 0; i < 100 && alive(pid); i++) await Bun.sleep(100);
};

const scratch = mkdtempSync(join(tmpdir(), "werk-b43-"));
const dist = join(scratch, "dist");
const built = Bun.spawnSync([join(root, "node_modules/.bin/vite"), "build", "--config", join(here, "b43_vite.config.ts")], {
  cwd: here,
  env: { ...process.env, WERK_HELDOUT_DIST: dist },
  stdout: "pipe",
  stderr: "pipe",
});
check(built.exitCode === 0, `client build failed: ${built.stdout}${built.stderr}`);

let server: ReturnType<typeof Bun.spawn> | undefined;
let url = "";
async function startServer(): Promise<void> {
  const proc = Bun.spawn([process.execPath, join(here, "b43_core.ts"), work, dist], { cwd: work, stdout: "pipe", stderr: "pipe", env: process.env });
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
async function stopServer(): Promise<void> {
  server?.kill("SIGTERM");
  await Promise.race([server?.exited, Bun.sleep(5000)]);
  await killCore();
}

const SUBTREE = "checkout";
const LONG =
  "Show a customer the full list of their open orders with every item, its price and the date of delivery, so that they can check an order before it ships";

interface TicketSpec {
  n: number;
  title: string;
  blockedBy?: number[];
  cites?: string[];
  touches?: string;
}
const ticketFile = (t: TicketSpec): string =>
  `title: ${t.title}\ncites: ${(t.cites ?? [SUBTREE]).join(", ")}\nblocked_by: ${(t.blockedBy ?? []).join(", ")}\nstories: 1\ntouches: ${t.touches ?? `module-${t.n}`}\n\n## What to build\n\nBuild the part ${t.n} of the checkout.\n\n## Acceptance criteria\n\n- [ ] Criterion ${t.n} holds for every customer.\n- [ ] Second criterion ${t.n} is shown.\n\n## Checks\n\n- \`make test\`\n- \`make lint\`\n`;

const card = (id: string, title: string, parent: string) => {
  sh(["add", id, "--title", title, "--why", `Why of ${id}.`, "--parent", parent, "--who", "you", "--unchallenged", "no other way was weighed", "--actor", "you"]);
  sh(["accept", id, "--actor", "you"]);
  sh(["kill", id, "--form", "revisit", "--actor", "you"]);
  sh(["status", id, "decided", "--actor", "you"]);
};

/** A decided card tree under what, the ticket files of the subtree, and its tickets placed on the board by the command line. */
function project(tickets: TicketSpec[], extraCards: string[] = []): void {
  card(SUBTREE, "A customer checks out", "what");
  for (const id of extraCards) card(id, `Card ${id} of the checkout`, SUBTREE);
  const plan = join(work, ".werk", "plan", SUBTREE);
  mkdirSync(join(plan, "tickets"), { recursive: true });
  for (const t of tickets) writeFileSync(join(plan, "tickets", `${String(t.n).padStart(2, "0")}-part.md`), ticketFile(t));
  writeFileSync(join(plan, "spec.md"), "## User stories\n\n1. As a customer, I want to check out.\n");
  sh(["ticket", "place", SUBTREE]);
}
const boardFile = join(work, ".werk", "board.jsonl");
const append = (...events: object[]) => appendFileSync(boardFile, events.map((e) => `${JSON.stringify(e)}\n`).join(""));
const boardEvents = (): Record<string, unknown>[] =>
  readFileSync(boardFile, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Record<string, unknown>);
const AT = "2026-01-01T00:00:00Z";
const list = () => sh(["ticket", "list"]);
const readyOrder = (out: string): string[] => {
  const lines = out.split("\n");
  const start = lines.findIndex((l) => /^ready \(\d+\)/.test(l));
  const ids: string[] = [];
  for (let i = start + 1; i < lines.length && /^ {2}/.test(lines[i] as string); i++) ids.push(((lines[i] as string).trim().split(/\s+/)[0]) as string);
  return ids;
};

const ids = (page: Page, column: string) =>
  page.locator(`[data-column-cards="${column}"] [data-ticket]`).evaluateAll((cards) => cards.map((c) => (c as HTMLElement).dataset.ticket));
const columns = ["blocked", "ready", "building", "merging", "done"];

let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
let failure: unknown;
let sleeper: ReturnType<typeof Bun.spawn> | undefined;
try {
  await startServer();
  browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const page = await context.newPage();

  if (scenario === "43.1") {
    project([
      { n: 1, title: LONG },
      { n: 2, title: "Pay for the order", blockedBy: [1] },
      { n: 3, title: "Print a receipt" },
    ]);
    // The third ticket is merged: it went through building and merging, as the loop moves it.
    const move = (id: string, to: string, maker: string) => ({ type: "board:moved", at: AT, actor: "loop", id, to, maker, reason: "" });
    append(move(`${SUBTREE}/03`, "building", "trigger"), move(`${SUBTREE}/03`, "merging", "builder-loop"), move(`${SUBTREE}/03`, "done", "merge-loop"));
    const shell = list();
    check(/ready \(1\)\n {2}checkout\/01/.test(shell), `shell: ready holds 01: ${shell}`);
    check(/blocked \(1\)\n {2}checkout\/02/.test(shell), `shell: blocked holds 02: ${shell}`);
    check(/done \(1\)\n {2}checkout\/03/.test(shell), `shell: done holds 03: ${shell}`);

    await page.goto(`${url}/board`);
    await page.locator('[data-column-box="ready"]').waitFor({ timeout: T });
    const tabs = page.getByRole("tab");
    const tabNames = (await tabs.allTextContents()).map((s) => s.trim());
    check(tabNames.length === 2, `two tabs: ${JSON.stringify(tabNames)}`);
    const boardTab = page.getByRole("tab", { name: /board/i });
    check((await boardTab.getAttribute("aria-selected")) === "true", "the Board tab is not active");
    const names = tabNames.map((s) => s.toLowerCase());
    check(names.indexOf("board") >= 0 && names.some((n) => n.includes("map")), `Board and map tabs: ${JSON.stringify(tabNames)}`);
    const mapTab = page.getByRole("tab", { name: /map/i });
    check((await mapTab.getAttribute("aria-selected")) !== "true", "the map tab is active too");
    const bx = await boardTab.boundingBox();
    const mx = await mapTab.boundingBox();
    check(bx && mx && Math.abs(bx.y - mx.y) < 20, "the tabs are not side by side");

    const headings = (await page.locator("[data-board] h2, [data-column-box] > h2").allTextContents()).map((s) => s.toLowerCase());
    for (const c of columns) check(headings.some((h) => h.trim().startsWith(c)), `column ${c} has no heading: ${JSON.stringify(headings)}`);
    check((await page.locator("[data-column-box]").count()) === 5, "five columns");
    const order = await page.locator("[data-column-box]").evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.columnBox));
    check(JSON.stringify(order) === JSON.stringify(columns), `column order ${JSON.stringify(order)}`);

    check(JSON.stringify(await ids(page, "ready")) === JSON.stringify(["checkout/01"]), `ready: ${JSON.stringify(await ids(page, "ready"))}`);
    check(JSON.stringify(await ids(page, "blocked")) === JSON.stringify(["checkout/02"]), `blocked: ${JSON.stringify(await ids(page, "blocked"))}`);
    check(JSON.stringify(await ids(page, "done")) === JSON.stringify(["checkout/03"]), `done: ${JSON.stringify(await ids(page, "done"))}`);
    check((await ids(page, "building")).length === 0 && (await ids(page, "merging")).length === 0, "building and merging are empty");

    // Each card: the id on its first row, the title below it.
    for (const [id, title] of [["checkout/01", LONG], ["checkout/02", "Pay for the order"], ["checkout/03", "Print a receipt"]] as const) {
      const c = page.locator(`[data-ticket="${id}"]`);
      const idRow = c.locator('[data-row="id"]');
      check(((await idRow.innerText()) ?? "").includes(id), `card ${id}: id on the first row: ${await idRow.innerText()}`);
      const t = c.locator('[data-text="title"]');
      check(((await t.innerText()) ?? "").trim().length > 0, `card ${id} shows a title`);
      const ib = await idRow.boundingBox();
      const tb = await t.boundingBox();
      check(ib && tb && tb.y >= ib.y + ib.height - 1, `card ${id}: the title is not below the id row`);
      if (id !== "checkout/01") check(((await t.innerText()) ?? "").trim() === title, `card ${id} title ${await t.innerText()}`);
    }
    // A long title is cut at the end with an ellipsis, and its full text shows on hover.
    const long = page.locator('[data-ticket="checkout/01"] [data-text="title"]');
    const cut = await long.evaluate((e) => {
      const s = getComputedStyle(e);
      return { clamp: s.getPropertyValue("-webkit-line-clamp"), overflow: s.overflow, ellipsis: s.textOverflow, scroll: e.scrollHeight, client: e.clientHeight, display: s.display };
    });
    check(cut.scroll > cut.client + 1, `the long title is not cut: ${JSON.stringify(cut)}`);
    check(cut.clamp !== "none" && cut.overflow === "hidden", `the long title has no clamp that ends in an ellipsis: ${JSON.stringify(cut)}`);
    await long.hover();
    check((await long.getAttribute("title")) === LONG, `hover title: ${await long.getAttribute("title")}`);
    const short = page.locator('[data-ticket="checkout/03"] [data-text="title"]');
    check(!((await short.evaluate((e) => e.scrollHeight > e.clientHeight + 1))), "the short title is cut");
  } else if (scenario === "43.2") {
    project(
      [
        { n: 1, title: LONG, blockedBy: [2], cites: [SUBTREE, "retry"], touches: "cart, payment" },
        { n: 2, title: "Pay for the order" },
        { n: 3, title: "Print a receipt" },
        { n: 4, title: "Email the receipt" },
      ],
      ["retry"],
    );
    const shell = list();
    check(/blocked \(1\)\n {2}checkout\/01/.test(shell) && /ready \(3\)/.test(shell), `shell: 01 blocked by 02: ${shell}`);

    await page.goto(`${url}/board`);
    await page.locator('[data-ticket="checkout/01"]').waitFor({ timeout: T });
    await page.evaluate(() => Object.assign(window, { noReload: true }));
    await page.locator('[data-ticket="checkout/01"]').click({ position: { x: 20, y: 40 } });
    await page.waitForURL(`${url}/board/${encodeURIComponent("checkout")}/01`, { timeout: T });
    check(new URL(page.url()).pathname === "/board/checkout/01", `address ${page.url()}`);
    const drawer = page.locator('[data-drawer="checkout/01"]');
    await drawer.waitFor({ timeout: T });
    // The drawer sits under the board.
    const colBox = await page.locator('[data-board="columns"]').boundingBox();
    const drBox = await drawer.boundingBox();
    check(colBox && drBox && drBox.y >= colBox.y + colBox.height - 2, `the drawer is not under the board: ${JSON.stringify({ colBox, drBox })}`);
    // Each column shows at most two cards and scrolls.
    for (const c of columns) {
      const holder = page.locator(`[data-column-cards="${c}"]`);
      const info = await holder.evaluate((e) => {
        const box = e.getBoundingClientRect();
        const cards = [...e.querySelectorAll("[data-ticket]")].map((x) => x.getBoundingClientRect());
        return {
          visible: cards.filter((r) => r.top >= box.top - 1 && r.bottom <= box.bottom + 1).length,
          total: cards.length,
          overflowY: getComputedStyle(e).overflowY,
          scrolls: e.scrollHeight > e.clientHeight + 1,
        };
      });
      check(info.visible <= 2, `column ${c} shows ${info.visible} cards`);
      check(info.overflowY === "auto" || info.overflowY === "scroll", `column ${c} does not scroll: ${info.overflowY}`);
      if (c === "ready") check(info.total === 3 && info.scrolls && info.visible === 2, `ready column: ${JSON.stringify(info)}`);
    }
    // The header: id, state chip, controls and the full title.
    const header = drawer.locator("[data-drawer-header]");
    check(((await header.innerText()) ?? "").includes("checkout/01"), "header lacks the id");
    check((await header.locator("[data-chip-state]").innerText()).toLowerCase().includes("blocked"), "header lacks the blocked state chip");
    check((await header.getByRole("button").count()) >= 2, "header lacks its controls");
    check((await header.getByRole("button", { name: "Archive" }).count()) === 1, "header lacks the Archive control");
    check(((await header.locator('[data-text="title"]').innerText()) ?? "").trim() === LONG, `header title: ${await header.locator('[data-text="title"]').innerText()}`);
    // The left rail.
    const rail = drawer.locator('[data-rail="open"]');
    await rail.waitFor({ timeout: T });
    const brief = rail.locator('[data-rail-part="brief"]');
    await brief.getByText("Build the part 1 of the checkout.").waitFor({ timeout: T });
    check((await brief.locator("li").count()) === 2, "brief lists two criteria");
    check((await brief.innerText()).includes("Criterion 1 holds for every customer."), "brief lacks a criterion");
    const chip = rail.locator('[data-rail-part="graph"] [data-chip="checkout/02"]');
    check((await chip.count()) === 1 && /ready/.test(await chip.innerText()), `blocker chip: ${await chip.allInnerTexts()}`);
    const cites = await rail.locator('[data-rail-part="cites"] a').allTextContents();
    check(JSON.stringify(cites.map((s) => s.trim()).sort()) === JSON.stringify(["checkout", "retry"]), `cited ids ${JSON.stringify(cites)}`);
    const mods = await rail.locator('[data-rail-part="touches"]').innerText();
    check(/cart/.test(mods) && /payment/.test(mods), `modules: ${mods}`);
    const checks = await rail.locator('[data-rail-part="checks"]').innerText();
    check(/make test/.test(checks) && /make lint/.test(checks), `checks: ${checks}`);

    await page.reload();
    await page.locator('[data-drawer="checkout/01"]').waitFor({ timeout: T });
    check(new URL(page.url()).pathname === "/board/checkout/01", `address after reload ${page.url()}`);
    await page.locator('[data-drawer="checkout/01"] [data-rail-part="cites"]').waitFor({ timeout: T });
    await page.goBack();
    await page.waitForURL(`${url}/board`, { timeout: T });
    await page.locator('[data-column-box="ready"]').waitFor({ timeout: T });
    check((await page.locator("[data-drawer]").count()) === 0, "the drawer is still open after Back");
    check((await page.locator("[data-column-box]").count()) === 5, "the full board is not shown after Back");
  } else if (scenario === "43.3") {
    project([
      { n: 1, title: "Pay for the order" },
      { n: 2, title: "Print a receipt" },
      { n: 3, title: "Email the receipt" },
    ]);
    await page.goto(`${url}/board/${SUBTREE}/99`);
    await page.locator('[data-column-box="ready"]').waitFor({ timeout: T });
    check((await page.locator("[data-drawer]").count()) === 0, "a drawer opened for 99");
    const msg = page.locator('[data-text="message"]');
    await msg.waitFor({ timeout: T });
    const text = ((await msg.innerText()) ?? "").toLowerCase();
    check(text.includes("checkout/99") && /not there|not found|no such/.test(text), `message: ${text}`);
    check((await page.locator("[data-column-box]").count()) === 5, "the board is not whole");
    check((await ids(page, "ready")).length === 3, "the board does not show its tickets");

    const res = await page.goto(`${url}/board/${SUBTREE}/01/extra`);
    await page.waitForLoadState("networkidle");
    const body = ((await page.locator("body").innerText()) ?? "").toLowerCase();
    check(/not found/.test(body), `no not-found message: ${body.slice(0, 200)}`);
    check((await page.locator("[data-column-box]").count()) === 0, "a board is shown on the extra path");
    check((await page.locator("[data-drawer]").count()) === 0, "a drawer is shown on the extra path");
    check(res?.status() === 404, `status ${res?.status()}`);
  } else if (scenario === "43.4") {
    project([
      { n: 1, title: "Pay for the order" },
      { n: 2, title: "Print a receipt" },
    ]);
    await page.goto(`${url}/board/${SUBTREE}/02`);
    const drawer = page.locator('[data-drawer="checkout/02"]');
    await drawer.waitFor({ timeout: T });
    check((await drawer.locator("[data-chip-state]").innerText()).toLowerCase().includes("ready"), "02 is not ready");
    await drawer.locator("[data-drawer-header]").getByRole("button", { name: "Archive" }).click();
    const confirm = page.locator('[data-confirm="archive"]');
    await confirm.waitFor({ timeout: T });
    const ctext = ((await confirm.innerText()) ?? "").toLowerCase();
    check(/reason/.test((await confirm.innerHTML()).toLowerCase()) && (await page.getByLabel("Reason").count()) === 1, "the confirmation asks for no reason");
    check(/an agent can restore it/.test(ctext), `the confirmation does not say an agent can restore it: ${ctext}`);
    // An empty reason is refused.
    await confirm.getByRole("button", { name: /archive/i }).click();
    await page.getByRole("alert").waitFor({ timeout: T });
    check((await page.getByRole("alert").innerText()).length > 0, "no refusal text");
    check((await drawer.locator("[data-archived]").count()) === 0, "the ticket shows as archived after an empty reason");
    check(/ready \(2\)/.test(list()) && /archived \(0\)/.test(list()), `shell after the empty reason: ${list()}`);
    // A reason archives it.
    const REASON = "scope moved to the next release";
    await page.getByLabel("Reason").fill(REASON);
    await confirm.getByRole("button", { name: /archive/i }).click();
    const note = drawer.locator("[data-archived]");
    await note.waitFor({ timeout: T });
    const shown = ((await note.innerText()) ?? "").trim();
    check(shown.includes(REASON), `drawer note lacks the reason: ${shown}`);
    const m = new RegExp(`archived by (.+): ${REASON}$`, "i").exec(shown);
    check(m, `drawer note has no actor: ${shown}`);
    const actor = (m?.[1] as string).trim();
    check(actor !== "" && actor !== "agent", `actor in the drawer: ${actor}`);
    const out = list();
    const line = out.split("\n").find((l) => l.includes("checkout/02") && /archived by/.test(l)) ?? "";
    check(line !== "", `no archived line for 02 in the shell: ${out}`);
    check(line.includes(`archived by ${actor}: ${REASON}`), `shell line differs from the drawer (${actor}): ${line}`);
  } else if (scenario === "43.5") {
    project([
      { n: 1, title: "Pay for the order" },
      { n: 2, title: "Print a receipt" },
    ]);
    check(JSON.stringify(readyOrder(list())) === JSON.stringify(["checkout/01", "checkout/02"]), `shell order at the start: ${list()}`);
    await page.goto(`${url}/board`);
    await page.locator('[data-ticket="checkout/01"]').waitFor({ timeout: T });
    check(JSON.stringify(await ids(page, "ready")) === JSON.stringify(["checkout/01", "checkout/02"]), "the ready column starts with 01 first");

    // Drag 02 above 01.
    await page.locator('[data-ticket="checkout/02"]').dragTo(page.locator('[data-ticket="checkout/01"]'));
    await page.waitForFunction(
      () => [...document.querySelectorAll('[data-column-cards="ready"] [data-ticket]')].map((e) => (e as HTMLElement).dataset.ticket).join() === "checkout/02,checkout/01",
      undefined,
      { timeout: T },
    );
    const shellOrder = readyOrder(list());
    check(JSON.stringify(shellOrder) === JSON.stringify(["checkout/02", "checkout/01"]), `shell order after the drag: ${JSON.stringify(shellOrder)}`);

    // No run is active: a drag into building does nothing.
    check((await page.locator("[data-trigger]").count()) === 0, "a build trigger shows with no run");
    await page.locator('[data-ticket="checkout/01"]').dragTo(page.locator('[data-column-box="building"]'));
    await Bun.sleep(1500);
    check((await ids(page, "building")).length === 0, "01 moved into building with no run");
    check((await ids(page, "ready")).includes("checkout/01"), "01 left ready with no run");
    check(!boardEvents().some((e) => e.type === "board:session-started" || (e.type === "board:moved" && e.to === "building")), "a build started with no run");
    check(/ready \(2\)/.test(list()) && /building \(0\)/.test(list()), `shell after the drag with no run: ${list()}`);

    // A run is active: its loop holds a live process (this test's own process).
    append({ type: "board:run-started", at: AT, actor: "loop", run: "checkout-r1", subtree: SUBTREE, pid: process.pid, commit: "abc" });
    await page.locator('[data-trigger="checkout/01"]').waitFor({ timeout: T });
    await page.locator('[data-ticket="checkout/01"]').dragTo(page.locator('[data-column-box="building"]'));
    await page.waitForFunction(
      () => [...document.querySelectorAll('[data-column-cards="building"] [data-ticket]')].map((e) => (e as HTMLElement).dataset.ticket).join() === "checkout/01",
      undefined,
      { timeout: T },
    );
    check(/building \(1\)\n {2}checkout\/01/.test(list()), `shell after the trigger: ${list()}`);
    // The scripted builder: a process that lives while its session is open in the board log.
    sleeper = Bun.spawn(["sleep", "600"], { stdout: "ignore", stderr: "ignore" });
    const log = join(work, ".werk", "transcripts", "s-01.jsonl");
    mkdirSync(join(work, ".werk", "transcripts"), { recursive: true });
    writeFileSync(log, `${JSON.stringify({ type: "text", at: AT, text: "building" })}\n`);
    append({ type: "board:session-started", at: AT, actor: "loop", id: "checkout/01", session: "s-01", pid: sleeper.pid, log });
    const dot = page.locator('[data-ticket="checkout/01"] [data-live-dot]');
    await dot.waitFor({ state: "visible", timeout: T });
    check((await page.locator('[data-ticket="checkout/02"] [data-live-dot]').count()) === 0, "02 shows a live dot");
    check((await page.locator('[data-column-cards="building"] [data-ticket="checkout/01"]').count()) === 1, "01 left building");
    // The builder ends.
    sleeper.kill("SIGKILL");
    await sleeper.exited;
    append({ type: "board:session-ended", at: AT, actor: "loop", id: "checkout/01", session: "s-01" });
    await dot.waitFor({ state: "detached", timeout: T });
    check((await page.locator("[data-live-dot]").count()) === 0, "a live dot is left");
  } else {
    throw new Error(`FAIL: no scenario ${scenario}`);
  }
} catch (e) {
  failure = e;
} finally {
  try {
    sleeper?.kill("SIGKILL");
  } catch {}
  await browser?.close();
  await stopServer();
}
if (failure) {
  console.error(String((failure as Error).stack ?? failure));
  process.exit(1);
}
console.log(`pass ${scenario}`);
