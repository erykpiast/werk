// v0/29 steps: the page of a card, its neighbour lists, mark traces and live notes.
// The command line and a real server run on a copy of the base project.
import { chromium, type Page } from "@playwright/test";

const root = process.env.WERK_ROOT as string;
const scenario = process.argv[2] as string;
const main = `${root}/server/cli/main.ts`;

function run(...args: string[]) {
  const r = Bun.spawnSync([process.execPath, main, ...args], { cwd: process.cwd(), env: process.env });
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
}
function werk(...args: string[]): string {
  const r = run(...args);
  if (r.code !== 0) throw new Error(`werk ${args.join(" ")} failed: ${r.out}${r.err}`);
  return r.out;
}
function check(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`FAIL: ${msg}`);
}
function card(id: string, title: string, parent = "what") {
  werk("add", id, "--title", title, "--why", `Why of ${id}.`, "--body", `Body of ${id}.`, "--parent", parent);
  werk("accept", id, "--actor", "you");
}
function decide(id: string) {
  werk("who", id, "me");
  werk("add", `${id}:opt0`, "--kind", "option", "--title", `Other way of ${id}`, "--why_not", "Weighed and lost.");
  werk("link", `${id}:opt0`, id, "--type", "alternative_to");
  werk("accept", `${id}:opt0`, "--actor", "you");
  werk("kill", id, "--form", "manual", "--text", "a test");
  werk("status", id, "decided");
}
const dep = (from: string, to: string, why = `${from} takes from ${to}`) =>
  werk("link", from, to, "--type", "depends_on", "--why", why);

async function freePort(): Promise<number> {
  const s = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  const p = s.port;
  s.stop(true);
  return p;
}
let server: ReturnType<typeof Bun.spawn> | undefined;
async function startServer(port: number): Promise<void> {
  server = Bun.spawn([process.execPath, main, "serve", "--dev", "--port", String(port)], {
    stdout: "pipe",
    stderr: "pipe",
    env: process.env,
  });
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/api/status`)).ok) return;
    } catch {}
    await Bun.sleep(100);
  }
  throw new Error("the server did not start");
}
const T = 10000;
async function open(page: Page, base: string, id: string) {
  await page.goto(`${base}/v/map/${id}`);
  await page.locator(`[data-view="card"][data-card="${id}"]`).waitFor({ timeout: T });
}
const text = async (page: Page, sel: string) => (await page.locator(sel).allInnerTexts()).join("\n");
const today = new Date().toISOString().slice(0, 10);

let failure: unknown;
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
try {
  card("app", "The app");
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  let id = "";
  if (scenario === "29.1") {
    card("S", "We bill per seat");
    card("I", "The invoice shows the seat count", "app");
    dep("I", "S", "Counts seats");
    id = "I";
  } else if (scenario === "29.2") {
    card("X", "Card X");
    decide("X");
    card("Y", "Card Y");
    dep("Y", "X", "Y bills the rate that X sets");
    decide("Y");
    werk("reopen", "X", "--reason", "invalidated", "--why", "Charging moves to usage.");
    id = "Y";
  } else if (scenario === "29.3") {
    card("P", "Card P");
    decide("P");
    card("M", "Card M");
    dep("M", "P");
    decide("M");
    card("Q", "Card Q");
    dep("Q", "M");
    decide("Q");
    werk("reopen", "P", "--reason", "postponed");
    id = "Q";
  } else if (scenario === "29.4") {
    card("S", "Pricing basis");
    werk("add", "E", "--kind", "source", "--title", "Seat source", "--finding", "Seats are counted monthly", "--url", "https://example.com/x");
    card("C", "Card C");
    werk("link", "C", "E", "--type", "supported_by");
    werk("accept", "E", "--actor", "you");
    werk("add", "G", "--title", "Grid G", "--why", "Why of G.", "--body", "Body of G.", "--parent", "what");
    dep("C", "G", "C uses the grid G proposes");
    id = "C";
  }
  await startServer(port);
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  await open(page, base, id);
  if (scenario === "29.1") {
    const refines = page.locator('[data-part="refines"]');
    check((await refines.count()) === 1, "a Refines list shows");
    const r = await refines.innerText();
    check(r.includes("Refines") && r.includes("#app") && r.includes("The app"), `Refines row: ${r}`);
    const d = await page.locator('[data-part="depends-on"]').innerText();
    check(d.includes("Depends on") && d.includes("#S") && d.includes("We bill per seat") && d.includes("Counts seats"), `Depends on row: ${d}`);
    check((await page.getByRole("heading", { name: "Evidence" }).count()) === 0, "no Evidence heading");
    check((await page.locator('[data-part="evidence"]').count()) === 0, "no evidence list");
    check((await page.locator('[data-part="options"]').count()) === 0, "no Options list");
    check((await page.getByRole("heading", { name: "Options" }).count()) === 0, "no Options heading");
  } else if (scenario === "29.2") {
    const t = page.locator('[data-part="trace"][data-mark="stale"]');
    check((await t.count()) === 1, "one stale trace block");
    const s = await t.innerText();
    check(s.includes("#X") && s.includes("invalidated") && s.includes(today), `trace header: ${s}`);
    check(s.includes("Charging moves to usage."), `trace text: ${s}`);
    check(s.includes("Y -> X") && s.includes("Y bills the rate that X sets"), `trace link: ${s}`);
    const body = await page.locator('[data-view="card"]').innerText();
    const target = await text(page, '[data-part="target-mark"]');
    check(target.includes("#X") && target.includes("invalidated") && target.includes(today) && target.includes("Charging moves to usage."), `target mark: ${target}`);
    const iMark = body.indexOf(target.split("\n")[0] as string);
    const iRow = body.indexOf("Y bills the rate that X sets", iMark);
    check(iMark >= 0 && iRow > iMark, "target explanation comes before list rows");
    const marksBeforeList = await page.evaluate(() => {
      const m = document.querySelector('[data-part="target-mark"]');
      const l = document.querySelector('[data-part="depends-on"]');
      return !!m && !!l && !!(m.compareDocumentPosition(l) & Node.DOCUMENT_POSITION_FOLLOWING);
    });
    check(marksBeforeList, "target-mark precedes the Depends on list");
  } else if (scenario === "29.3") {
    const t = page.locator('[data-part="trace"][data-mark="paused"]');
    check((await t.count()) === 1, "one paused trace block");
    const s = await t.innerText();
    check(s.includes("#P") && /postponed/i.test(s), `paused header: ${s}`);
    check(/via\s+M\b/.test(s) && s.includes("nearest to P first"), `cards between: ${s}`);
    check(s.includes("depends_on"), `last hop: ${s}`);
    check((await page.locator('[data-part="trace"][data-mark="stale"]').count()) === 0, "no stale trace block");
  } else if (scenario === "29.4") {
    const ev = await page.locator('[data-part="evidence"]').innerText();
    check(ev.includes("#E") && ev.includes("Seats are counted monthly"), `Evidence row: ${ev}`);
    const row = page.locator('[data-part="depends-on"] [data-part="link-row"]', { hasText: "#G" });
    check((await row.count()) === 1, "Depends on row for #G");
    const rt = await row.innerText();
    check(rt.includes("pending") && rt.includes("C uses the grid G proposes"), `G row: ${rt}`);
    werk("say", "C", "See #S for the pricing basis");
    const note = page.locator('[data-part="notes"] [data-part="note"]', { hasText: "pricing basis" });
    await note.waitFor({ timeout: T });
    const a = note.locator('a', { hasText: "#S" });
    check((await a.count()) >= 1, "#S is a link");
    const href = (await a.first().getAttribute("href")) ?? "";
    check(href.endsWith("/S") || href.includes("/S"), `link href: ${href}`);
    const last = await page.evaluate(() => {
      const n = document.querySelector('[data-part="notes"]');
      const v = document.querySelector('[data-view="card"]');
      return !!n && !!v && !(n.compareDocumentPosition(v.lastElementChild as Element) & Node.DOCUMENT_POSITION_FOLLOWING);
    });
    check(last, "notes are at the end of the page");
  }
} catch (e) {
  failure = e;
} finally {
  await browser?.close();
  server?.kill();
}
if (failure) {
  console.error(String(failure instanceof Error ? failure.message : failure));
  process.exit(1);
}
