// Browser steps of 53.x. Usage: bun plan.ts <step>. Environment: URL (the core), SCRIPT (fake-agent script), SCRATCH.
import { chromium, type Page } from "@playwright/test";
import { spawnSync } from "node:child_process";

const URL_ = process.env.URL as string;
const step = process.argv[2] as string;
const T = 45000;

const problems: string[] = [];
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) problems.push(what);
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<V>(read: () => Promise<V | undefined | false | null> | V | undefined | false | null, what: string, ms = T): Promise<V> {
  const end = Date.now() + ms;
  let last: unknown;
  for (;;) {
    try {
      const v = await read();
      if (v) return v;
    } catch (e) { last = e; }
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}${last ? ` (${last})` : ""}`);
    await sleep(100);
  }
}
async function board(): Promise<any> {
  const r = await fetch(`${URL_}/api/board.list`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  const j: any = await r.json();
  if (!j.ok) throw new Error(`board.list: ${j.error}`);
  return j.result;
}
const alive = (pid: number | null | undefined) => {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch { return false; }
};
const text = async (page: Page, sel: string) => ((await page.locator(sel).first().textContent({ timeout: 3000 }).catch(() => null)) ?? "").replace(/\s+/g, " ").trim();
const count = (page: Page, sel: string) => page.locator(sel).count();

/** The processes below a pid (children, grandchildren), with their command lines. */
function descendants(root: number): { pid: number; cmd: string }[] {
  const rows = spawnSync("ps", ["-axo", "pid=,ppid=,command="], { encoding: "utf8" }).stdout.split("\n").map((l) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(l)).filter(Boolean) as RegExpExecArray[];
  const out: { pid: number; cmd: string }[] = [];
  const seen = new Set([root]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const r of rows) if (seen.has(Number(r[2])) && !seen.has(Number(r[1]))) { seen.add(Number(r[1])); out.push({ pid: Number(r[1]), cmd: r[3] as string }); grew = true; }
  }
  return out;
}
const tickets = (b: any) => b.tickets as any[];
const col = (b: any, id: string) => tickets(b).find((t) => t.id === id)?.column;

/** The Build press of the map card of shop. Returns when the press has been handled. */
async function pressBuildOnMap(page: Page) {
  await page.goto(`${URL_}/map/shop`);
  const btn = page.locator('[data-build="shop"]');
  await btn.waitFor({ timeout: T });
  check((await btn.textContent())?.trim() === "Build" && (await btn.isEnabled()), "map card offers an enabled Build before the press");
  await btn.click();
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  const consoleErrors: string[] = [];
  page.on("pageerror", (e) => consoleErrors.push(String(e)));
  try {
    await run(page);
  } finally {
    // end every process of the builds
    try {
      const b = await board();
      for (const p of [...b.plans.map((x: any) => x.pid), ...b.runs.map((x: any) => x.pid), ...b.tickets.map((x: any) => x.session?.pid)])
        if (p) { try { process.kill(-p, "SIGKILL"); } catch {} try { process.kill(p, "SIGKILL"); } catch {} }
    } catch {}
    await browser.close();
  }
  if (problems.length) { console.log(`\n${problems.length} check(s) failed:\n- ${problems.join("\n- ")}`); process.exit(1); }
}

async function run(page: Page) {
  if (step === "53_1") {
    await pressBuildOnMap(page);
    await until(async () => (await board()).plans.length > 0, "a plan on the board");
    await page.goto(`${URL_}/board`);
    const card = page.locator('[data-plan-card="plan-shop"]');
    await card.waitFor({ timeout: T });
    check(true, "plan card plan-shop appears on the board");
    const plansTop = (await page.locator('[data-board="plans"]').boundingBox())?.y ?? -1;
    const colsTop = (await page.locator('[data-board="columns"]').boundingBox())?.y ?? -1;
    check(plansTop >= 0 && plansTop < colsTop, `plan card row (y=${plansTop}) is above the columns (y=${colsTop})`);
    check((await card.locator('[data-link="subtree"]').getAttribute("href")) === "/map/shop", "plan card links the subtree /map/shop");
    check((await text(page, '[data-plan-card="plan-shop"] [data-link="subtree"]')) === "shop", "plan card names the subtree: " + (await text(page, '[data-plan-card="plan-shop"] [data-link="subtree"]')));
    check((await card.getAttribute("data-state")) === "building", "plan card state is building: " + (await card.getAttribute("data-state")));
    const chip = await text(page, '[data-plan-card="plan-shop"] [data-chip-state]');
    check(/building/i.test(chip), `chip says building: "${chip}"`);
    const detail = await text(page, '[data-plan-card="plan-shop"] [data-text="detail"]');
    check(/\b2\b.*ticket/i.test(detail), `plan card shows the number of tickets (2): "${detail}"`);
    const ids = await page.locator("[data-ticket]").evaluateAll((els) => els.map((e) => e.getAttribute("data-ticket")));
    check(new Set(ids).size === 2 && ids.includes("shop/01") && ids.includes("shop/02"), `board holds tickets shop/01 and shop/02: ${ids}`);
    for (const id of ["shop/01", "shop/02"]) {
      const href = await page.locator(`[data-ticket="${id}"] [data-link="plan"]`).first().getAttribute("href").catch(() => null);
      check(href === "/board#plan-shop", `ticket ${id} links to the plan card: ${href}`);
    }
    const readyIds = await page.locator('[data-column-cards="ready"] [data-ticket]').evaluateAll((els) => els.map((e) => e.getAttribute("data-ticket")));
    check(readyIds.includes("shop/02"), `ready column holds a placed ticket: ${readyIds}`);
    const b = await board();
    console.log("tickets:", tickets(b).map((t) => `${t.id}:${t.column}`).join(" "));
    // all tickets that the press placed were in ready first: the builder takes shop/01 at once, so only the log can say
    await page.goto(`${URL_}/map/shop`);
    const marker = page.locator('[data-marker="planning"]').first();
    await marker.waitFor({ timeout: T });
    check((await marker.getAttribute("href")) === "/board#plan-shop", "root card shows planning marker linking to the plan card");
    check((await count(page, '[data-build-action="build"]')) === 0, "map card offers no Build control");
    const btns = await page.locator("button").allTextContents();
    check(!btns.some((t) => t.trim() === "Build"), `no button reads Build: ${JSON.stringify(btns.map((t) => t.trim()))}`);
  } else if (step === "53_2") {
    await page.goto(`${URL_}/map/shop`);
    const btn = page.locator('[data-build="shop"]');
    await btn.waitFor({ timeout: T });
    check((await btn.textContent())?.trim() === "Build", "the button reads Build");
    check(await btn.isDisabled(), "Build is disabled (grey)");
    check((await page.locator('[data-build-control="shop"]').getAttribute("data-grey")) !== null, "control carries the grey mark");
    const reason = await text(page, '[data-build-control="shop"] [data-text="build-reason"]');
    check(reason.includes("#shop-open"), `the reason names the open child: "${reason}"`);
    await btn.click({ force: true, timeout: 3000 }).catch((e) => console.log("click:", String(e).split("\n")[0]));
    await sleep(1500);
    const b = await board();
    check(b.runs.length === 0 && b.plans.length === 0 && tickets(b).length === 0, `no run, no plan, no ticket: runs=${b.runs.length} plans=${b.plans.length} tickets=${tickets(b).length}`);
    await page.goto(`${URL_}/board`);
    await sleep(500);
    check((await count(page, "[data-plan-card]")) === 0, "no plan card on the board");
  } else if (step === "53_3") {
    await pressBuildOnMap(page);
    await until(async () => col(await board(), "shop/01") === "building", "shop/01 in building");
    const b0 = await board();
    check(col(b0, "shop/02") === "ready", `shop/02 is ready: ${col(b0, "shop/02")}`);
    const runPid = b0.runs[0]?.pid;
    // map card
    await page.goto(`${URL_}/map/shop`);
    const mb = page.locator('[data-build="shop"]');
    await mb.waitFor({ timeout: T });
    check((await mb.textContent())?.trim() === "Resume", "map card shows Resume");
    check(await mb.isDisabled(), "map Resume is disabled");
    check((await count(page, '[data-build-action="build"]')) === 0 && (await count(page, "text=Restart")) === 0, "map card shows neither Build nor Restart");
    const mr = await text(page, '[data-build-control="shop"] [data-text="build-reason"]');
    check(/Blocked by the run/.test(mr) && /Checkout retries a failed payment/.test(mr), `map reason names the blocking run: "${mr}"`);
    check((await page.locator('[data-link="blocking-plan"]').first().getAttribute("href")) === "/board#plan-shop", "map control links to the plan card");
    await mb.click({ force: true, timeout: 3000 }).catch((e) => console.log("click:", String(e).split("\n")[0]));
    await sleep(1500);
    // plan card
    await page.goto(`${URL_}/board`);
    const card = page.locator('[data-plan-card="plan-shop"]');
    await card.waitFor({ timeout: T });
    const pb = card.locator('[data-build="shop"]');
    await pb.waitFor({ timeout: T });
    check((await pb.textContent())?.trim() === "Resume", "plan card shows Resume");
    check(await pb.isDisabled(), "plan Resume is disabled");
    check((await card.locator('[data-build-action="build"]').count()) === 0 && (await card.getByText("Restart").count()) === 0, "plan card shows neither Build nor Restart");
    const pr = await text(page, '[data-plan-card="plan-shop"] [data-text="build-reason"]');
    check(/Blocked by the run/.test(pr) && /Checkout retries a failed payment/.test(pr), `plan reason names the blocking run: "${pr}"`);
    check((await card.locator('[data-link="blocking-plan"]').getAttribute("href")) === "/board#plan-shop", "plan control links to the plan card");
    await pb.click({ force: true, timeout: 3000 }).catch((e) => console.log("click:", String(e).split("\n")[0]));
    await sleep(1500);
    const b1 = await board();
    check(b1.runs.length === 1 && b1.plans.length === 1 && b1.runs[0].pid === runPid && alive(runPid), `still one run (pid ${runPid}) and one plan: runs=${b1.runs.length} plans=${b1.plans.length}`);
    check((await count(page, "[data-plan-card]")) === 1, "still one plan card");
    check(col(b1, "shop/01") === "building" && col(b1, "shop/02") === "ready", "tickets unchanged: building and ready");
  } else if (step === "53_4") {
    await pressBuildOnMap(page);
    await until(async () => col(await board(), "shop/01") === "done" && col(await board(), "shop/02") === "building", "shop/01 done, shop/02 building");
    await page.goto(`${URL_}/board`);
    const card = page.locator('[data-plan-card="plan-shop"]');
    await card.locator('[data-action="stop"]').click();
    await card.locator('[data-action="confirm-stop"]').click();
    await until(async () => (await card.getAttribute("data-state")) === "stopped", "plan card stopped");
    const b0 = await board();
    check(col(b0, "shop/01") === "done" && col(b0, "shop/02") === "ready", `setup: shop/01 done, shop/02 ready: ${tickets(b0).map((t) => `${t.id}:${t.column}`)}`);
    // the resumed builder is slow, so that the building state can be seen
    const r = spawnSync("bun", [`${process.env.S2}/plan_script.ts`, process.env.SCRIPT as string, "hold", "hold", "slow:two.txt"], { encoding: "utf8" });
    if (r.status !== 0) throw new Error("script: " + r.stderr);
    await page.goto(`${URL_}/map/shop`);
    const btn = page.locator('[data-build="shop"]');
    await btn.waitFor({ timeout: T });
    check((await btn.textContent())?.trim() === "Resume" && (await btn.isEnabled()), "map card offers enabled Resume");
    await btn.click();
    const warn = await text(page, '[data-slot="map-warning"]');
    check(!/refused/i.test(warn), `no refusal after the press: "${warn}"`);
    await until(async () => (await board()).runs.some((r: any) => alive(r.pid)), "the resumed run to live", 30000);
    await page.goto(`${URL_}/board`);
    const card2 = page.locator('[data-plan-card="plan-shop"]');
    await card2.waitFor({ timeout: T });
    const building = await until(async () => (await card2.getAttribute("data-state")) === "building", "plan card building again", 8000).then(() => true, () => false);
    const cards = await page.locator("[data-plan-card]").evaluateAll((els) => els.map((e) => e.getAttribute("data-plan-card") + "=" + e.getAttribute("data-state")));
    console.log("plan cards after the press:", cards.join(", "), "; plans on board:", JSON.stringify((await board()).plans.map((p: any) => [p.id, p.pid, p.result, p.endedAt, p.reason])), "runs:", JSON.stringify((await board()).runs.map((r: any) => [r.id, r.pid, r.plan])));
    check(building, `plan card shows building again (state ${await card2.getAttribute("data-state")})`);
    const bld = await until(async () => col(await board(), "shop/02") === "building", "shop/02 building", 8000).then(() => true, () => false);
    check(bld, "the ready ticket builds (moves to building)");
    const done2 = await until(async () => col(await board(), "shop/02") === "done", "shop/02 done", 30000).then(() => true, () => false);
    check(done2, "the ready ticket finishes: " + tickets(await board()).map((t) => `${t.id}:${t.column}`));
    const b2 = await board();
    check(col(b2, "shop/01") === "done", "the done ticket stays done");
    check(tickets(b2).length === 2, `no second ticket set on the board: ${tickets(b2).length} tickets`);
    const ids = await page.locator("[data-ticket]").evaluateAll((els) => els.map((e) => e.getAttribute("data-ticket")));
    check(ids.length === 2, `DOM shows two tickets: ${ids}`);
  } else if (step === "53_5") {
    await pressBuildOnMap(page);
    await until(async () => col(await board(), "shop/01") === "building", "shop/01 building");
    await page.goto(`${URL_}/board`);
    const card = page.locator('[data-plan-card="plan-shop"]');
    await card.waitFor({ timeout: T });
    check((await page.locator('[data-column-cards="building"] [data-ticket="shop/01"]').count()) === 1, "ticket in the building column");
    const b0 = await board();
    const sess = b0.tickets.find((t: any) => t.id === "shop/01")?.session?.pid;
    const planPid = b0.plans[0].pid as number;
    const agents = await until(async () => { const d = descendants(planPid).filter((p) => /claude/.test(p.cmd)); return d.length ? d : undefined; }, "the builder (fake claude) process below the plan process", 20000);
    console.log("builder processes:", agents.map((a) => `${a.pid} ${a.cmd.slice(0, 80)}`).join(" | "), "; session pid", sess, "; plan pid", planPid);
    check(alive(sess) && agents.every((a) => alive(a.pid)), `builder of the ticket lives`);
    await card.locator('[data-action="stop"]').click();
    const conf = card.locator('[data-confirm="stop"]');
    await conf.waitFor({ timeout: 3000 });
    const ct = (await conf.textContent())?.replace(/\s+/g, " ") ?? "";
    check(/shop/.test(ct) && /whole/i.test(ct) && /ends/i.test(ct) && /tickets stay/i.test(ct), `confirmation names subtree and says whole process ends and tickets stay: "${ct}"`);
    await card.locator('[data-action="keep-running"]').click();
    check((await conf.count()) === 0, "Keep running closes the confirmation");
    await sleep(800);
    check((await page.locator('[data-column-cards="building"] [data-ticket="shop/01"]').count()) === 1 && alive(sess) && agents.every((a) => alive(a.pid)), "ticket stays in building, builder lives");
    await card.locator('[data-action="stop"]').click();
    await card.locator('[data-action="confirm-stop"]').click();
    await until(async () => (await card.getAttribute("data-state")) === "stopped", "plan card stopped");
    check(true, "plan card shows stopped");
    const reason = await text(page, '[data-plan-card="plan-shop"] [data-text="reason"]');
    check(/stopped by a person/.test(reason), `reason: "${reason}"`);
    check((await card.locator('[data-action="stop"]').count()) === 0, "no Stop control");
    await until(async () => !alive(sess) && agents.every((a) => !alive(a.pid)) && !alive(planPid), "builder gone", 10000).then(() => check(true, "builder of the ticket ended (agent and run process)"), () => check(false, `builder still alive: session ${sess} ${alive(sess)}, agents ${agents.map((a) => alive(a.pid))}`));
    const inReady = await until(async () => (await page.locator('[data-column-cards="ready"] [data-ticket="shop/01"]').count()) === 1, "ticket in ready", 8000).then(() => true, () => false);
    check(inReady, "ticket moved from building to ready");
  } else if (step === "53_6") {
    await pressBuildOnMap(page);
    await until(async () => col(await board(), "shop/01") === "building", "shop/01 building");
    await page.goto(`${URL_}/board`);
    const card = page.locator('[data-plan-card="plan-shop"]');
    await card.waitFor({ timeout: T });
    check((await card.getAttribute("data-state")) === "building", "plan card shows building");
    const b0 = await board();
    const pid = b0.plans[0].pid as number;
    const sess = b0.tickets.find((t: any) => t.id === "shop/01")?.session?.pid;
    console.log(`plan pid ${pid}, run pid ${b0.runs[0]?.pid}, builder pid ${sess}`);
    process.kill(pid, "SIGKILL");
    await until(async () => !alive(pid), "plan process gone");
    await page.reload();
    { const bb = await board(); console.log("board after kill: livePlans=" + JSON.stringify(bb.livePlans) + " liveRuns=" + JSON.stringify(bb.liveRuns) + " plans=" + JSON.stringify(bb.plans.map((p: any) => [p.id, p.pid, p.result])) + " runs=" + JSON.stringify(bb.runs.map((r: any) => [r.id, r.pid, r.endedAt, r.stopped])) + " tickets=" + JSON.stringify(bb.tickets.map((t: any) => [t.id, t.column, t.session?.pid]))); }
    const card2 = page.locator('[data-plan-card="plan-shop"]');
    await card2.waitFor({ timeout: T });
    check((await card2.getAttribute("data-state")) === "stopped", `after reload the plan card shows stopped: ${await card2.getAttribute("data-state")}`);
    check((await card2.locator('[data-action="stop"]').count()) === 0, "no Stop control");
    const reason = await text(page, '[data-plan-card="plan-shop"] [data-text="reason"]');
    console.log(`reason: "${reason}"`);
    const pb = card2.locator('[data-build="shop"]');
    check((await pb.count()) === 1 && (await pb.textContent())?.trim() === "Resume" && (await pb.isEnabled()), "plan card offers enabled Resume");
    await page.goto(`${URL_}/map/shop`);
    const mb = page.locator('[data-build="shop"]');
    await mb.waitFor({ timeout: T });
    check((await mb.textContent())?.trim() === "Resume" && (await mb.isEnabled()), "map card offers enabled Resume");
    await mb.click();
    const started = await until(async () => (await board()).runs.some((r: any) => alive(r.pid)), "a live run after Resume", 30000).then(() => true, () => false);
    const warn = await text(page, '[data-slot="map-warning"]');
    console.log("after Resume: warning=" + JSON.stringify(warn) + " runs=" + JSON.stringify((await board()).runs.map((r: any) => [r.id, r.pid, r.stopped])));
    check(!/refused/i.test(warn), `pressing Resume is not refused: "${warn}"`);
    const b1 = await board();
    check(started && b1.runs.some((r: any) => r.pid && alive(r.pid) && r.pid !== pid), `a new run process lives after the press: ${JSON.stringify(b1.runs.map((r: any) => [r.id, r.pid]))}`);
  } else throw new Error(`no step ${step}`);
  if (consoleErrorsOf().length) console.log("page errors:", consoleErrorsOf());
}
function consoleErrorsOf(): string[] { return []; }
await main();
