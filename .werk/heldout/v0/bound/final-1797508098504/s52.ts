// v0/52 steps: the drawer of a ticket (status line, pass tabs, step boxes, live log, decisions) in a real browser,
// on a copy of the base project, served by the checkout's own core. The board and pipeline logs are written as the loop writes them.
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Locator, type Page } from "@playwright/test";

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

const scratch = mkdtempSync(join(tmpdir(), "werk-s52-"));
const dist = join(scratch, "dist");
const built = Bun.spawnSync([join(root, "node_modules/.bin/vite"), "build", "--config", join(here, "s52_vite.config.ts")], {
  cwd: here,
  env: { ...process.env, WERK_HELDOUT_DIST: dist },
  stdout: "pipe",
  stderr: "pipe",
});
check(built.exitCode === 0, `client build failed: ${built.stdout}${built.stderr}`);

let server: ReturnType<typeof Bun.spawn> | undefined;
let url = "";
async function startServer(): Promise<void> {
  const proc = Bun.spawn([process.execPath, join(here, "s52_core.ts"), work, dist], { cwd: work, stdout: "pipe", stderr: "pipe", env: process.env });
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

// ---- the logs, as the loop writes them ----
const T0 = Date.parse("2026-01-01T00:00:00Z");
const at = (seconds: number) => new Date(T0 + seconds * 1000).toISOString();
type Ev = Record<string, unknown>;
const boardFile = join(work, ".werk", "board.jsonl");
const pipeFile = join(work, ".werk", "pipeline.jsonl");
const lines = (events: Ev[]) => events.map((e) => `${JSON.stringify(e)}\n`).join("");
const appendBoard = (...events: Ev[]) => appendFileSync(boardFile, lines(events));
const appendPipe = (...events: Ev[]) => appendFileSync(pipeFile, lines(events));

const board = (type: string, seconds: number, fields: Ev): Ev => ({ type, at: at(seconds), actor: "loop", ...fields });
const planned = (id: string, title: string) => board("board:planned", 0, { id, title, blockedBy: [] });
const moved = (id: string, to: string, maker: string, seconds: number, reason = "") => board("board:moved", seconds, { id, to, maker, reason });
const buildStarted = (id: string, run: string, seconds: number) =>
  board("board:build-started", seconds, { id, run, cap: 5, branch: `werk-build/${id.replace("/", "-")}` });
const session = (id: string, seconds: number, log: string) => board("board:session-started", seconds, { id, session: `s-${id.replace("/", "-")}`, pid: process.pid, log });

const step = (kind: "started" | "ended", seconds: number, run: string, id: string, fields: Ev): Ev => ({
  type: `pipeline:${kind}`,
  at: at(seconds),
  actor: "loop",
  run,
  step: id,
  ...fields,
});
const span = (run: string, id: string, from: number, to: number, start: Ev, end: Ev = {}): Ev[] => [
  step("started", from, run, id, start),
  step("ended", to, run, id, { wallMs: (to - from) * 1000, result: "green", ...end }),
];
const RED = { result: "red", gate: "check", cause: "code" };
const pass = (run: string, word: string, b: number, p: number, from: number, to: number, end: Ev = {}) =>
  span(run, `${word}.b${b}.p${p}`, from, to, { kind: "pass", parent: `${word}.b${b}`, pass: p }, end);
const part = (run: string, word: string, b: number, p: number, name: string, kind: string, label: string, from: number, to: number, end: Ev = {}) =>
  span(run, `${word}.b${b}.p${p}.${name}`, from, to, { kind, label, parent: `${word}.b${b}.p${p}`, pass: p }, end);

// ---- the page ----
const rgb = (locator: Locator, property: "color" | "borderLeftColor"): Promise<[number, number, number]> =>
  locator.evaluate((el, prop) => {
    const css = getComputedStyle(el)[prop as "color"];
    const c = document.createElement("canvas");
    c.width = c.height = 1;
    const ctx = c.getContext("2d") as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = css;
    ctx.fillRect(0, 0, 1, 1);
    const d = ctx.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2]] as [number, number, number];
  }, property);
const isRed = ([r, g, b]: number[]) => (r as number) > (g as number) + 30 && (r as number) > (b as number) + 30;
const isGreen = ([r, g, b]: number[]) => (g as number) > (r as number) + 20 && (g as number) > (b as number) + 20;
const isBlue = ([r, g, b]: number[]) => (b as number) > (r as number) + 20 && (b as number) > (g as number);

const drawerOf = async (page: Page, id: string): Promise<Locator> => {
  await page.goto(`${url}/board/${id}`);
  const drawer = page.locator(`[data-drawer="${id}"]`);
  await drawer.waitFor({ timeout: T });
  return drawer;
};
const boxNames = (drawer: Locator, column: number) =>
  drawer.locator(`[data-column-index="${column}"] [data-box]`).evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.box as string));

let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
let failure: unknown;
try {
  mkdirSync(join(work, ".werk", "checks"), { recursive: true });
  mkdirSync(join(work, ".werk", "transcripts"), { recursive: true });
  const context0 = undefined;
  void context0;

  if (scenario === "52.1") {
    const W = "checkout-01";
    writeFileSync(join(work, ".werk", "checks", "types-b1.txt"), "src/cart.ts(12,5): error TS2322: Type 'string' is not assignable to type 'number'.\n");
    writeFileSync(
      boardFile,
      lines([
        planned("checkout/01", "A customer sees the cart total"),
        moved("checkout/01", "building", "trigger", 1),
        buildStarted("checkout/01", "r1", 2),
        moved("checkout/01", "ready", "builder-loop", 20),
        moved("checkout/01", "building", "trigger", 30),
        buildStarted("checkout/01", "r1", 31),
        moved("checkout/01", "merging", "builder-loop", 60),
        moved("checkout/01", "done", "merge-loop", 70, "merged"),
      ]),
    );
    writeFileSync(
      pipeFile,
      lines([
        ...span("r1", `${W}.b1`, 2, 20, { kind: "build" }, { result: "red", gate: "check", cause: "code" }),
        ...pass("r1", W, 1, 1, 3, 19, RED),
        ...part("r1", W, 1, 1, "agent", "agent", "builder pass 1", 4, 10),
        ...part("r1", W, 1, 1, "check-types", "check", "make types", 11, 18, { ...RED, detail: "checks/types-b1.txt" }),
        ...span("r1", `${W}.b2`, 31, 60, { kind: "build" }),
        ...pass("r1", W, 2, 1, 32, 59),
        ...part("r1", W, 2, 1, "agent", "agent", "builder pass 1", 33, 38),
        ...part("r1", W, 2, 1, "check-types", "check", "make types", 39, 42),
        ...part("r1", W, 2, 1, "check-lint", "check", "make lint", 40, 44),
        ...part("r1", W, 2, 1, "check-test", "check", "make test", 45, 50),
      ]),
    );
    await startServer();
    browser = await chromium.launch();
    const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
    const drawer = await drawerOf(page, "checkout/01");

    const tabs = await drawer.locator('[role="tab"]').evaluateAll((els) => els.map((e) => (e as HTMLElement).innerText.trim()));
    check(JSON.stringify(tabs) === JSON.stringify(["1 - 1", "2 - 1"]), `the row of tabs is two tabs 1 - 1 and 2 - 1: ${JSON.stringify(tabs)}`);
    const t1 = drawer.locator('[role="tab"]', { hasText: "1 - 1" });
    const t2 = drawer.locator('[role="tab"]', { hasText: "2 - 1" });
    const c1 = await rgb(t1, "color");
    const c2 = await rgb(t2, "color");
    check(isRed(c1), `tab 1 - 1 is not red: ${c1}`);
    check(isGreen(c2), `tab 2 - 1 is not green: ${c2}`);
    const b1 = await t1.boundingBox();
    const b2 = await t2.boundingBox();
    check(b1 && b2, "tabs have no box");
    const gap = (b2 as { x: number }).x - ((b1 as { x: number; width: number }).x + (b1 as { width: number }).width);
    check(gap >= 4 && gap <= 40, `a small gap separates the tabs: ${gap}px`);
    check((await t2.getAttribute("aria-selected")) === "true", "tab 2 - 1 is not selected");
    check((await t1.getAttribute("aria-selected")) !== "true", "tab 1 - 1 is selected too");
    const boxes = await drawer.locator("[data-box]").count();
    check(boxes >= 3, `the steps of 2 - 1 are not drawn as boxes: ${boxes}`);
    const line = drawer.locator("[data-status-line]");
    const lc = await rgb(line, "borderLeftColor");
    check(isGreen(lc), `the status line is not green: ${lc}`);
    const lineText = (await line.innerText()).replace(/\s+/g, " ");
    const second = (await line.locator('[data-text="status-detail"]').innerText()).toLowerCase();
    check(second.includes("merge"), `the second line does not name the merge: ${lineText}`);

    await t1.click();
    check((await t1.getAttribute("aria-selected")) === "true", "tab 1 - 1 did not open");
    await drawer.locator('[data-box="types"]').click();
    const detail = drawer.locator("[data-box-details]");
    await detail.waitFor({ timeout: T });
    const dtext = await detail.innerText();
    check(dtext.includes("error TS2322"), `the details lack the type errors: ${dtext}`);
    check(/gate\s+check/i.test(dtext), `the details lack the gate: ${dtext}`);
    check(/cause\s+code/i.test(dtext), `the details lack the cause: ${dtext}`);
  } else if (scenario === "52.2") {
    const W = "checkout-01";
    writeFileSync(
      boardFile,
      lines([planned("checkout/01", "A customer sees the cart total"), moved("checkout/01", "building", "trigger", 1), buildStarted("checkout/01", "r1", 2), moved("checkout/01", "ready", "builder-loop", 200)]),
    );
    writeFileSync(
      pipeFile,
      lines([
        ...span("r1", `${W}.b1`, 2, 200, { kind: "build" }, { result: "red", gate: "check", cause: "code" }),
        // Pass 1: Implement, then Types and Lint together, then Tests, Grader and Review together.
        ...pass("r1", W, 1, 1, 3, 60),
        ...part("r1", W, 1, 1, "agent", "agent", "builder pass 1", 4, 10),
        ...part("r1", W, 1, 1, "check-types", "check", "make types", 11, 20),
        ...part("r1", W, 1, 1, "check-lint", "check", "make lint", 12, 21),
        ...part("r1", W, 1, 1, "check-test", "check", "make test", 30, 40),
        ...part("r1", W, 1, 1, "grade", "grade", "grade", 31, 50),
        ...part("r1", W, 1, 1, "review", "review", "review of pass 1", 32, 45),
        // Pass 2: Types fails while Lint runs, and nothing after it starts.
        ...pass("r1", W, 1, 2, 61, 120, RED),
        ...part("r1", W, 1, 2, "agent", "agent", "builder pass 2", 62, 70),
        ...part("r1", W, 1, 2, "check-types", "check", "make types", 71, 80, RED),
        ...part("r1", W, 1, 2, "check-lint", "check", "make lint", 72, 85),
      ]),
    );
    await startServer();
    browser = await chromium.launch();
    const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
    const drawer = await drawerOf(page, "checkout/01");
    const lower = (names: string[]) => names.map((n) => n.toLowerCase());

    await drawer.locator('[role="tab"]', { hasText: "1 - 2" }).click();
    const c0 = lower(await boxNames(drawer, 0));
    const c1 = lower(await boxNames(drawer, 1));
    const c2 = lower(await boxNames(drawer, 2));
    check(JSON.stringify(c0) === JSON.stringify(["implement"]), `first column of 1 - 2: ${JSON.stringify(c0)}`);
    check(JSON.stringify([...c1].sort()) === JSON.stringify(["lint", "types"]), `second column of 1 - 2: ${JSON.stringify(c1)}`);
    check(c2.length === 3 && /^tests?$/.test(c2.find((n) => n.startsWith("test")) ?? "") && c2.includes("grader") && c2.includes("review"), `third column of 1 - 2: ${JSON.stringify(c2)}`);
    check((await drawer.locator("[data-column-index]").count()) === 3, "1 - 2 has more or fewer than three columns");
    for (const box of await drawer.locator('[data-column-index="2"] [data-box]').all()) {
      const style = await box.evaluate((el) => getComputedStyle(el).borderTopStyle);
      check(style === "dashed", `a box that never started is not dashed: ${style}`);
    }
    for (const name of ["implement", "types", "lint"]) {
      const box = drawer.locator("[data-column-index] [data-box]").filter({ hasText: new RegExp(`^\\s*${name}`, "i") });
      const text = (await box.first().innerText()).replace(/\s+/g, " ");
      check(new RegExp(`^${name}`, "i").test(text), `box ${name} shows no name: ${text}`);
      check(/passed|failed|running/i.test(text), `box ${name} shows no state: ${text}`);
      check(/\d+(\.\d)? (ms|s|min)/.test(text), `box ${name} shows no wall time: ${text}`);
    }
    const typesText = (await drawer.locator('[data-column-index="1"] [data-box]').filter({ hasText: /types/i }).innerText()).toLowerCase();
    check(typesText.includes("failed"), `the Types box of 1 - 2 does not show failed: ${typesText}`);

    await drawer.locator('[role="tab"]', { hasText: "1 - 1" }).click();
    const d1 = lower(await boxNames(drawer, 1));
    const d2 = lower(await boxNames(drawer, 2));
    check(JSON.stringify([...d1].sort()) === JSON.stringify(["lint", "types"]), `second column of 1 - 1: ${JSON.stringify(d1)}`);
    check(d2.length === 3 && d2.includes("grader") && d2.includes("review") && d2.some((n) => n.startsWith("test")), `third column of 1 - 1: ${JSON.stringify(d2)}`);
    check((await drawer.locator("[data-column-index]").count()) === 3, "1 - 1 has more or fewer than three columns");
  } else if (scenario === "52.3") {
    const W = "checkout-01";
    const log = "transcripts/live.jsonl";
    writeFileSync(join(work, ".werk", log), "");
    writeFileSync(
      boardFile,
      lines([
        planned("checkout/01", "A customer sees the cart total"),
        moved("checkout/01", "building", "trigger", 1),
        buildStarted("checkout/01", "r1", 2),
        moved("checkout/01", "blocked", "builder-loop", 500, "stuck: 5 failed passes use the retry cap"),
      ]),
    );
    const pipe: Ev[] = [...span("r1", `${W}.b1`, 2, 500, { kind: "build" }, { result: "red", gate: "check", cause: "code" })];
    for (let p = 1; p <= 5; p++) {
      const from = 3 + (p - 1) * 90;
      pipe.push(
        ...pass("r1", W, 1, p, from, from + 85, RED),
        ...part("r1", W, 1, p, "agent", "agent", `builder pass ${p}`, from + 1, from + 10),
        ...part("r1", W, 1, p, "check-lint", "check", "make lint", from + 11, from + 40, RED),
      );
    }
    writeFileSync(pipeFile, lines(pipe));
    await startServer();
    browser = await chromium.launch();
    const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
    const drawer = await drawerOf(page, "checkout/01");
    const line = drawer.locator("[data-status-line]");
    await line.waitFor({ timeout: T });
    const head = (await line.locator('[data-text="status"]').innerText()).trim();
    check(head === "Failed at 1 - 5: check lint red", `the status line reads: ${head}`);
    const lc = await rgb(line, "borderLeftColor");
    check(isRed(lc), `the status line is not red: ${lc}`);
    const second = (await line.locator('[data-text="status-detail"]').innerText()).trim();
    check(second !== "", "the second line is empty");
    check(/failed .*(ago|just now)/i.test(second), `the second line gives no time of the failure: ${second}`);
    check(/lint|gate/i.test(second), `the second line gives no detail: ${second}`);

    // A new build starts: the ticket is freed, triggered, and its first pass runs the implement stage.
    appendBoard(
      moved("checkout/01", "ready", "agent", 600, "freed by the person"),
      moved("checkout/01", "building", "trigger", 601),
      buildStarted("checkout/01", "r2", 602),
      session("checkout/01", 603, log),
    );
    appendPipe(
      step("started", 602, "r2", `${W}.b2`, { kind: "build" }),
      step("started", 603, "r2", `${W}.b2.p1`, { kind: "pass", parent: `${W}.b2`, pass: 1 }),
      step("started", 604, "r2", `${W}.b2.p1.agent`, { kind: "agent", label: "builder pass 1", parent: `${W}.b2.p1`, pass: 1 }),
    );
    await page.waitForFunction(
      () => document.querySelector('[data-status-line] [data-text="status"]')?.textContent?.trim() === "Building 2 - 1: implement",
      undefined,
      { timeout: T },
    );
    const lc2 = await rgb(line, "borderLeftColor");
    check(isBlue(lc2) || (await line.getAttribute("data-tone")) === "building", `the status line is not blue: ${lc2}`);
    check(isBlue(lc2), `the status line is not blue: ${lc2}`);
    const tab = drawer.locator('[role="tab"]', { hasText: "2 - 1" });
    check((await tab.getAttribute("aria-selected")) === "true", "tab 2 - 1 is not selected");
    check((await tab.getAttribute("data-tab-state")) === "running", `tab 2 - 1 does not show as running: ${await tab.getAttribute("data-tab-state")}`);
  } else if (scenario === "52.4") {
    const W = "checkout-01";
    writeFileSync(
      boardFile,
      lines([
        planned("checkout/01", "A saved filter keeps its order after a reload"),
        moved("checkout/01", "building", "trigger", 1),
        buildStarted("checkout/01", "r1", 2),
        board("board:graded", 50, {
          id: "checkout/01",
          pass: 1,
          lines: [
            { item: "card:ui-filter-order", score: 2, gap: "The order is lost after a reload.", decision: false, regression: false, passed: false },
            { item: "criterion-1", score: 5, gap: "", decision: false, regression: false, passed: true },
          ],
          missing: [],
        }),
        moved("checkout/01", "ready", "builder-loop", 120),
      ]),
    );
    writeFileSync(
      pipeFile,
      lines([
        ...span("r1", `${W}.b1`, 2, 120, { kind: "build" }, { result: "red", gate: "grader", cause: "judge" }),
        ...pass("r1", W, 1, 1, 3, 60, { result: "red", gate: "grader", cause: "judge" }),
        ...part("r1", W, 1, 1, "agent", "agent", "builder pass 1", 4, 10),
        ...part("r1", W, 1, 1, "check-types", "check", "make types", 11, 20),
        ...part("r1", W, 1, 1, "check-lint", "check", "make lint", 12, 21),
        ...part("r1", W, 1, 1, "grade", "grade", "grade", 30, 50, { result: "red", gate: "grader", cause: "judge" }),
      ]),
    );
    await startServer();
    browser = await chromium.launch();
    const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
    const drawer = await drawerOf(page, "checkout/01");
    await drawer.locator('[role="tab"]', { hasText: "1 - 1" }).click();
    await drawer.locator('[data-box="Grader"]').click();
    const detail = drawer.locator("[data-box-details]");
    await detail.waitFor({ timeout: T });
    const items = await detail.locator("[data-grade-line]").evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.gradeLine));
    check(items.length === 2, `the details list ${items.length} scored cards, not 2: ${JSON.stringify(items)}`);
    const row = detail.locator('[data-grade-line="card:ui-filter-order"]');
    const text = (await row.innerText()).replace(/\s+/g, " ");
    check(text.includes("#ui-filter-order"), `the row lacks the card: ${text}`);
    check(text.includes("2 of 5"), `the row lacks the score 2 of 5: ${text}`);
    check(text.includes("The order is lost after a reload."), `the row lacks the comment: ${text}`);
    const status = (await drawer.locator("[data-status-line]").innerText()).replace(/\s+/g, " ");
    check(/grader/i.test(status) && status.includes("#ui-filter-order"), `the status line does not name the grader and #ui-filter-order: ${status}`);
  } else if (scenario === "52.5") {
    const W = "checkout-01";
    const log = "transcripts/live.jsonl";
    const ev = (seconds: number, fields: Ev) => `${JSON.stringify({ at: at(seconds), ...fields })}\n`;
    const logFile = join(work, ".werk", log);
    writeFileSync(
      logFile,
      ev(100, { type: "text", text: "first line of the builder" }) +
        ev(101, { type: "tool_call", name: "Bash", input: { command: "ls" } }) +
        ev(102, { type: "overseer", action: "checked the silence clock" }),
    );
    await startServer();
    // Cards for the decisions of ticket 02: a proposal (not accepted), an accepted card, and one that the map does not hold.
    const card = (id: string) => sh(["add", id, "--title", `Decision ${id}`, "--why", `Why of ${id}.`, "--parent", "what", "--who", "you", "--unchallenged", "no other way was weighed", "--actor", "you"]);
    card("checkout-02-d1");
    card("checkout-02-d2");
    sh(["accept", "checkout-02-d2", "--actor", "you"]);
    const decided = (n: number) =>
      board("board:decided", 300 + n, {
        id: "checkout/02",
        obligation: "ob2",
        question: `Question ${n}?`,
        options: [{ label: "Only way", why: "" }],
        chosen: 0,
        rule: `Rule ${n} of the build.`,
        why: "Because.",
        review: "revisit at any time",
        card: "ui-filter-order",
        basis: [],
        unchallenged: "no other way was weighed",
      });
    appendBoard(
      planned("checkout/01", "A saved filter keeps its order after a reload"),
      moved("checkout/01", "building", "trigger", 1),
      buildStarted("checkout/01", "r1", 2),
      session("checkout/01", 3, log),
      board("board:obligation-opened", 4, { id: "checkout/01", obligation: "ob1", run: "r1", cards: ["ui-filter-order"] }),
      board("board:followed", 5, { id: "checkout/01", obligation: "ob1", cards: ["ui-filter-order"] }),
      planned("checkout/02", "A customer sees the cart total"),
      board("board:run-started", 1, { run: "r1", subtree: "checkout", pid: process.pid, commit: "abc" }),
      moved("checkout/02", "building", "trigger", 6),
      buildStarted("checkout/02", "r1", 7),
      board("board:obligation-opened", 8, { id: "checkout/02", obligation: "ob2", run: "r1", cards: ["ui-filter-order"] }),
      decided(1),
      decided(2),
      decided(3),
      board("board:cards-proposed", 400, { run: "r1", cards: ["checkout-02-d1", "checkout-02-d2", "checkout-02-d3"] }),
      moved("checkout/02", "ready", "builder-loop", 410),
    );
    appendPipe(
      step("started", 2, "r1", `${W}.b1`, { kind: "build" }),
      step("started", 3, "r1", `${W}.b1.p1`, { kind: "pass", parent: `${W}.b1`, pass: 1 }),
      step("started", 4, "r1", `${W}.b1.p1.agent`, { kind: "agent", label: "builder pass 1", parent: `${W}.b1.p1`, pass: 1 }),
    );
    browser = await chromium.launch();
    const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
    const drawer = await drawerOf(page, "checkout/01");
    const logEl = drawer.locator("[data-log]");
    await logEl.waitFor({ timeout: T });
    const items = logEl.locator("li");
    await page.waitForFunction(() => document.querySelectorAll("[data-log] li").length >= 3, undefined, { timeout: T });
    const texts = (await items.allInnerTexts()).map((s) => s.replace(/\s+/g, " ").trim());
    check(texts.length === 3, `one line for each event, 3 expected: ${JSON.stringify(texts)}`);
    check(texts[0]?.includes(at(100)) && texts[0].includes("first line of the builder"), `line 1 lacks its time or text: ${texts[0]}`);
    check(texts[1]?.includes(at(101)) && texts[1].includes("Bash"), `line 2 lacks its time or text: ${texts[1]}`);
    check(texts[2]?.includes(at(102)) && /overseer/i.test(texts[2]), `the overseer line is missing or has no time: ${texts[2]}`);
    // New lines appear as the builder writes them, with no reload.
    appendFileSync(logFile, ev(110, { type: "text", text: "second line of the builder" }));
    await page.waitForFunction(() => /second line of the builder/.test(document.querySelector("[data-log]")?.textContent ?? ""), undefined, { timeout: T });
    check((await items.count()) === 4, `the log has ${await items.count()} lines, 4 expected`);

    // Decisions of ticket 01: no decision, so the cards it followed.
    const dec = drawer.locator('[data-section="decisions"]');
    const decText = (await dec.innerText()).replace(/\s+/g, " ");
    check(/No new card/.test(decText) && decText.includes("#ui-filter-order"), `the Decisions section of a build with no decision reads: ${decText}`);

    // Hide the rail and double the log height.
    const before = (await logEl.boundingBox())?.height ?? 0;
    check((await drawer.locator('[data-rail="open"]').count()) === 1, "the rail is not open at the start");
    await drawer.getByRole("button", { name: /hide the rail/i }).click();
    await drawer.locator('[data-rail="folded"]').waitFor({ timeout: T });
    check((await drawer.locator('[data-rail="open"]').count()) === 0, "the rail did not fold away");
    const after = (await logEl.boundingBox())?.height ?? 0;
    check(before > 0 && after / before > 1.9 && after / before < 2.1, `the log is not twice as high: ${before} -> ${after}`);
    await page.reload();
    const drawer2 = page.locator('[data-drawer="checkout/01"]');
    await drawer2.waitFor({ timeout: T });
    await drawer2.locator("[data-log]").waitFor({ timeout: T });
    check((await drawer2.locator('[data-rail="folded"]').count()) === 1, "after a reload the rail is not hidden");
    const again = (await drawer2.locator("[data-log]").boundingBox())?.height ?? 0;
    check(Math.abs(again - after) < 2, `after a reload the log is not tall: ${again} vs ${after}`);

    // Ticket 02 made three decisions: each card is marked proposal, accepted or gone.
    const d2 = await drawerOf(page, "checkout/02");
    await d2.locator('[data-section="decisions"]').waitFor({ timeout: T });
    const tag = async (n: number) => (await d2.locator(`[data-decision="checkout-02-d${n}"] [data-tag]`).innerText()).trim();
    check((await tag(1)) === "proposal", `decision 1 is marked ${await tag(1)}`);
    check((await tag(2)) === "accepted", `decision 2 is marked ${await tag(2)}`);
    check((await tag(3)) === "gone", `decision 3 is marked ${await tag(3)}`);
    const t2 = (await d2.locator('[data-section="decisions"]').innerText()).replace(/\s+/g, " ");
    check(!/No new card/.test(t2), `a build with decisions says No new card: ${t2}`);
  } else {
    throw new Error(`no scenario ${scenario}`);
  }
  console.log(`PASS ${scenario}`);
} catch (e) {
  failure = e;
}
await browser?.close();
await stopServer();
if (failure) {
  console.error(failure instanceof Error ? failure.message : String(failure));
  process.exit(1);
}
process.exit(0);
