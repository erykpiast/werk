// v0/28 steps: the card page, in a real browser on a copy of the base project.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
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

// A real card takes add and accept; a decided card also needs who decides and a kill criterion.
const real = (id: string, title: string, parent: string, why = `Why of ${id}.`) => {
  sh(["add", id, "--title", title, "--why", why, "--parent", parent]);
  sh(["accept", id, "--actor", "you"]);
};
const decide = (id: string, title: string, parent: string) => {
  real(id, title, parent);
  sh(["edit", id, "--who", "me"]);
  sh(["kill", id, "--form", "revisit"]);
  sh(["status", id, "decided"]);
};

const scratch = mkdtempSync(join(tmpdir(), "werk-w28-"));
const dist = join(scratch, "dist");
const b = Bun.spawnSync([join(root, "node_modules/.bin/vite"), "build", "--config", join(here, "u16_vite.config.ts")], {
  cwd: here,
  env: { ...process.env, WERK_HELDOUT_DIST: dist },
  stdout: "pipe",
  stderr: "pipe",
});
check(b.exitCode === 0, `client build failed: ${b.stdout}${b.stderr}`);

let server: ReturnType<typeof Bun.spawn> | undefined;
let url = "";
async function startServer(port?: string): Promise<void> {
  const args = [join(here, "s21_core.ts"), work, dist, ...(port ? [port] : [])];
  const proc = Bun.spawn([process.execPath, ...args], { cwd: work, stdout: "pipe", stderr: "pipe", env: process.env });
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

const marker = (page: Page) => page.evaluate(() => Object.assign(window, { noReload: true }));
const kept = (page: Page) => page.evaluate(() => (window as { noReload?: boolean }).noReload === true);

const norm = (s: string) => s.replace(/\s+/g, " ").trim();
const logLines = (): string => readFileSync(join(work, ".werk", "log.jsonl"), "utf8");
const after = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
let failure: unknown;
try {
  await startServer();
  browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const page = await context.newPage();

  if (scenario === "28.1") {
    real("I", "The invoice shows the seat count", "what");
    sh(["edit", "I", "--who", "me"]);
    sh(["add", "I:opt0", "--kind", "option", "--title", "Show the seat count on the dashboard only", "--why_not", "Customers read the invoice, not the dashboard."]);
    sh(["link", "I:opt0", "I", "--type", "alternative_to"]);
    sh(["accept", "I:opt0", "--actor", "you"]);
    sh(["kill", "I", "--form", "manual", "--text", "Look at the seat count again", "--review-date", "2030-01-01"]);
    sh(["kill", "I", "--form", "metric", "--source", "billing disputes", "--metric", "seat disputes", "--threshold", "above 3", "--window", "7 days", "--min-sample", "50", "--fallback", "I:opt0"]);
    sh(["status", "I", "decided"]);
    await page.goto(`${url}/map/I`);
    await page.locator('[data-hero="I"]').waitFor({ timeout: T });
    const order = await page.evaluate(() => {
      const root = document.querySelector('[data-page="card"]') as Element;
      const kids = [...root.children] as HTMLElement[];
      return kids.map((k) => (k.querySelector("[data-hero]") || k.matches("[data-hero]") ? "hero" : (k.dataset.panel ?? "?")));
    });
    check(order[0] === "hero", `the hero is first: ${order}`);
    check(order[1] === "kills", `the kill criteria come right after the hero: ${order}`);
    const rows = page.locator('[data-section="kills"] [data-kill]');
    check((await rows.count()) === 2, `two kill rows: ${await rows.count()}`);
    const t0 = norm(await rows.nth(0).innerText());
    const t1 = norm(await rows.nth(1).innerText());
    check(t0.includes("2030-01-01") && t0.includes("Look at the seat count again"), `row 1 is the review date: ${t0}`);
    check(["seat disputes", "billing disputes", "above 3", "7 days", "50"].every((w) => t1.includes(w)), `row 2 is the metric: ${t1}`);
    for (const i of [0, 1]) {
      const r = rows.nth(i);
      check((await r.locator('[data-tag="kill-state"]').innerText()).trim() !== "", `row ${i + 1} has no state chip`);
      check((await r.locator('[data-tag="kill-trigger"]').innerText()).trim() !== "", `row ${i + 1} has no trigger chip`);
    }
    const fb = rows.nth(1).locator("a[data-fallback]");
    check((await fb.count()) === 1 && (await fb.getAttribute("data-fallback")) === "I:opt0", "the metric row has no link to the fallback option");
    check(decodeURIComponent((await fb.getAttribute("href")) ?? "").endsWith("I:opt0"), `fallback href: ${await fb.getAttribute("href")}`);
    check((await rows.nth(0).locator("a[data-fallback]").count()) === 0, "the review date row shows a fallback link");
    await marker(page);
    const logBefore = logLines();
    const shown = sh(["show", "I"]);
    for (const i of [0, 1]) await rows.nth(i).click({ position: { x: 8, y: 8 } });
    await rows.nth(0).locator('[data-row="kill-words"]').click();
    await Bun.sleep(500);
    check(page.url() === `${url}/map/I`, `the address changed: ${page.url()}`);
    check(await kept(page), "a click loaded a page");
    check((await rows.count()) === 2, "the rows changed after a click");
    check(logLines() === logBefore, "a click on a row wrote to the log");
    check(sh(["show", "I"]) === shown, "the card changed after a click");
  } else if (scenario === "28.2") {
    // The top card is decided from the start and holds no kill criterion.
    real("O", "An open card with no criterion", "what");
    await page.goto(`${url}/map/what`);
    await page.locator('[data-hero="what"]').waitFor({ timeout: T });
    check(/decided/.test(await page.locator('[data-hero="what"] [data-tag="status"]').innerText()), "the card is not decided");
    const kill = page.locator('[data-section="kills"]');
    check((await kill.locator("[data-kill]").count()) === 0, "a row shows for a card with no criterion");
    check((await kill.locator('[data-mark="no-kill"], [data-mark="unchallenged"]').count()) >= 1, `no unchallenged ring: ${await kill.innerHTML()}`);
    check(/nothing marks when to revisit/i.test(await kill.innerText()), `the page does not say nothing marks the revisit: ${await kill.innerText()}`);
    await page.goto(`${url}/map/O`);
    await page.locator('[data-hero="O"]').waitFor({ timeout: T });
    check(/open/.test(await page.locator('[data-hero="O"] [data-tag="status"]').innerText()), "O is not open");
    const k2 = page.locator('[data-section="kills"]');
    const empty = k2.locator("[data-kill-empty]");
    check((await empty.count()) === 1, `one empty row: ${await empty.count()}`);
    check(/no kill criterion is recorded yet/i.test(await empty.innerText()), `its words: ${await empty.innerText()}`);
    const dashed = await empty.evaluate((e) => getComputedStyle(e).borderTopStyle);
    check(dashed === "dashed", `the row is not dashed: ${dashed}`);
    await marker(page);
    const logBefore = logLines();
    const shown = sh(["show", "O"]);
    await empty.click();
    await Bun.sleep(500);
    check(page.url() === `${url}/map/O`, `the address changed: ${page.url()}`);
    check(await kept(page), "a click loaded a page");
    check(logLines() === logBefore && sh(["show", "O"]) === shown, "a click on the row changed the card");
  } else if (scenario === "28.3") {
    real("app", "The app", "what");
    real("S", "We bill per seat", "what");
    real("I", "The invoice shows the seat count", "app");
    real("P", "The invoice PDF has a seat column", "what");
    real("kid", "A sub-card of the invoice", "I");
    sh(["link", "I", "S", "--type", "depends_on", "--why", "Counts seats"]);
    sh(["link", "P", "I", "--type", "depends_on", "--why", "Reads the seat count"]);
    await page.goto(`${url}/map/I`);
    await page.locator('[data-hero="I"]').waitFor({ timeout: T });
    const links = page.locator('[data-section="links"]');
    await links.waitFor({ timeout: T });
    const list = (name: string) => links.locator(`[data-links="${name}"]`);
    const refines = norm(await list("refines").innerText());
    check(/^Refines/i.test(refines) && refines.includes("#app") && refines.includes("The app"), `Refines list: ${refines}`);
    const dep = norm(await list("depends_on").innerText());
    check(/^Depends on/i.test(dep) && dep.includes("#S") && dep.includes("We bill per seat") && dep.includes("Counts seats"), `Depends on list: ${dep}`);
    const back = norm(await list("depended_on").innerText());
    check(/^Depend on this card/i.test(back) && back.includes("#P") && back.includes("Reads the seat count"), `Depend on this card list: ${back}`);
    check((await list("evidence").count()) === 0, "an Evidence list shows");
    check(!/evidence/i.test(await page.locator('[data-page="card"]').innerText().then((t) => t.replace(/\d+ evidence/gi, ""))), "the word Evidence shows");
    const subs = page.locator('[data-section="subcards"]');
    check((await subs.count()) === 1, "no sub-cards section");
    const first = await page.evaluate(() => {
      const s = document.querySelector('[data-section="subcards"]') as Element;
      const l = document.querySelector('[data-section="links"]') as Element;
      return !!(s.compareDocumentPosition(l) & Node.DOCUMENT_POSITION_FOLLOWING);
    });
    check(first, "the sub-cards do not show before the lists");
  } else if (scenario === "28.4") {
    decide("S", "We bill per seat", "what");
    decide("I", "The invoice shows the seat count", "what");
    sh(["link", "I", "S", "--type", "depends_on", "--why", "Counts seats"]);
    sh(["reopen", "S", "--reason", "invalidated", "--why", "Charging moves to usage."]);
    sh(["say", "I", "Check the seat count with finance", "--actor", "you"]);
    await page.goto(`${url}/map/I`);
    await page.locator('[data-hero="I"]').waitFor({ timeout: T });
    const trace = page.locator('[data-trace="stale"]');
    await trace.waitFor({ timeout: T });
    const tt = norm(await trace.innerText());
    check(/^STALE from #S, invalidated, \d{4}-\d{2}-\d{2}/.test(tt), `the stale block head: ${tt}`);
    check(tt.includes("Charging moves to usage.") && tt.includes("Counts seats"), `the stale block words: ${tt}`);
    const before = await page.evaluate(() => {
      const t = document.querySelector('[data-trace="stale"]') as Element;
      const d = document.querySelector('[data-links="depends_on"]') as Element;
      return !!d && !!(t.compareDocumentPosition(d) & Node.DOCUMENT_POSITION_FOLLOWING);
    });
    check(before, "the trace block does not show before the Depends on list");
    const notes = page.locator('[data-section="notes"]');
    check(norm(await notes.innerText()).includes("Check the seat count with finance"), `the note: ${await notes.innerText()}`);
    const last = await page.evaluate(() => {
      const panels = [...document.querySelectorAll('[data-page="card"] > [data-panel]')];
      const n = document.querySelector('[data-section="notes"]') as Element;
      return !!panels.at(-1)?.contains(n);
    });
    check(last, "the note does not show at the end of the page");
  } else if (scenario === "28.5") {
    real("I", "The invoice shows the seat count", "what");
    await page.goto(`${url}/map/I`);
    await page.locator('[data-hero="I"]').waitFor({ timeout: T });
    await page.goto(`${url}/map/I/extra`);
    await page.getByText(/not found/i).first().waitFor({ timeout: T });
    const text = norm(await page.locator("body").innerText());
    check(/not found/i.test(text) && /not in the map/i.test(text), `no not-found message: ${text}`);
    check((await page.locator('[data-hero="I"]').count()) === 0, "the page of I shows");
    check(!text.includes("The invoice shows the seat count"), `the title of I shows: ${text}`);
  } else throw new Error(`unknown scenario ${scenario}`);
} catch (e) {
  failure = e;
}
try {
  await browser?.close();
} catch {}
await stopServer();
rmSync(scratch, { recursive: true, force: true });
if (failure) {
  console.log(String((failure as Error).stack ?? failure));
  process.exit(1);
}
console.log("ok");
process.exit(0);
