// v0/45 build steps: an accepted amend starts a reviewer. A served copy of the base project, a scripted reviewer, Playwright for pages.
// Usage: bun y45.ts <scenario>   (WERK_BASE is the base project; WERK_ROOT is the checkout)
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { chromium } from "@playwright/test";
import { readRecords } from "@werk/fake-agent";

const root = process.env.WERK_ROOT as string;
const base = process.env.WERK_BASE as string;
if (!root || !base) throw new Error("WERK_ROOT and WERK_BASE must be set");
const cli = `${root}/core/program/src/cli.ts`;
const scenario = process.argv[2] as string;
const here = `${root}/.werk-heldout`;

const work = realpathSync(mkdtempSync(join(tmpdir(), "y45-")));
const proj = join(work, "proj");
cpSync(base, proj, { recursive: true });
const scriptPath = join(work, "script.json");
const env: Record<string, string> = {
  ...(process.env as Record<string, string>),
  BUN_OPTIONS: `--tsconfig-override=${here}/m25_tsconfig.json`,
  PATH: [`${here}/y45-bin`, ...(process.env.PATH ?? "").split(delimiter)].join(delimiter),
  WERK_FAKE_SCRIPT: scriptPath,
  PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH ?? `${process.env.HOME}/Library/Caches/ms-playwright`,
};
delete env.WERK_SESSION;

type Step = Record<string, unknown>;
const result = (): Step => ({ event: { type: "result", subtype: "success", is_error: false, total_cost_usd: 0.1, duration_ms: 10 } });
const play = (reviewer: Step[][]) => writeFileSync(scriptPath, JSON.stringify({ roles: { reviewer: { replies: reviewer } } }));

async function werk(args: string[]) {
  const p = Bun.spawn([process.execPath, cli, ...args], { cwd: proj, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { out, err: err.replace(/^Internal error: directory mismatch.*\n/gm, ""), code };
}
async function ok(args: string[]) {
  const r = await werk(args);
  if (r.code !== 0) throw new Error(`FAIL: werk ${args.join(" ")} exit ${r.code}: ${r.err}${r.out}`);
  return r.out;
}
function check(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`FAIL: ${msg}`);
}
const until = async <T>(read: () => Promise<T | undefined | false> | T | undefined | false, what: string, ms = 15000): Promise<T> => {
  const deadline = Date.now() + ms;
  for (;;) {
    const v = await read();
    if (v) return v;
    if (Date.now() > deadline) throw new Error(`FAIL: timed out waiting for ${what}`);
    await Bun.sleep(50);
  }
};

let server: ReturnType<typeof Bun.spawn> | undefined;
let url = "";
async function serve() {
  server = Bun.spawn([process.execPath, `${here}/y45_core.ts`, proj, process.env.WERK_DIST as string], { cwd: proj, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const reader = (server.stdout as ReadableStream<Uint8Array>).getReader();
  const dec = new TextDecoder();
  let seen = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) throw new Error(`FAIL: werk serve ended before it served: ${seen}`);
    seen += dec.decode(value, { stream: true });
    const m = seen.match(/serving .* at (http:\/\/\S+)/);
    if (m) {
      url = (m[1] as string).replace(/\/$/, "");
      break;
    }
  }
  void (async () => {
    for (;;) if ((await reader.read()).done) return;
  })();
  void new Response(server.stderr as ReadableStream).text();
}

/** A decided card. `deps` are linked before the card is decided. */
async function decided(id: string, who: "me" | "you", deps: string[] = []) {
  await ok(["add", id, "--title", `Card ${id} states a choice`, "--why", `Why of ${id}.`, "--parent", "what", "--who", who, "--unchallenged", "no other way was weighed", "--actor", "you"]);
  await ok(["accept", id, "--actor", "you"]);
  for (const d of deps) await ok(["link", id, d, "--type", "depends_on", "--why", `${id} takes ${d}`, "--actor", "you"]);
  await ok(["kill", id, "--form", "revisit", "--actor", "you"]);
  await ok(["status", id, "decided", "--actor", "you"]);
}
const staleIds = async () => (await ok(["stale"])).match(/#[\w-]+/g)?.map((s) => s.slice(1)) ?? [];
const reviewerLaunches = () => readRecords(scriptPath).filter((r) => r.kind === "launch" && r.role === "reviewer");
const reviewerRan = () => readRecords(scriptPath).filter((r) => r.kind === "run");
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const liveRecord = () => {
  const p = join(proj, ".werk", "review-live.json");
  return existsSync(p) ? (JSON.parse(readFileSync(p, "utf8")) as { cards: string[]; pid: number }) : undefined;
};

const browser = await chromium.launch();
async function pageOf(path: string) {
  const page = await browser.newPage();
  page.on("console", (m) => process.env.Y45_DEBUG && console.log("console:", m.text()));
  page.on("requestfailed", (r) => process.env.Y45_DEBUG && console.log("reqfail:", r.url()));
  page.on("response", (r) => process.env.Y45_DEBUG && r.status() >= 400 && console.log("resp", r.status(), r.url()));
  const resp = await page.goto(`${url}${path}`);
  await page.waitForLoadState("networkidle").catch(() => {});
  return { page, status: resp?.status() ?? 0 };
}

let failure: unknown;
try {
  await main();
} catch (e) {
  failure = e;
} finally {
  await browser.close().catch(() => {});
  if (server) {
    server.kill();
    await server.exited;
  }
  // Stop the core, which runs in its own process.
  try {
    const core = JSON.parse(readFileSync(join(proj, ".werk", "core.json"), "utf8")) as { pid: number };
    process.kill(core.pid, "SIGTERM");
  } catch {}
  rmSync(work, { recursive: true, force: true });
}
if (failure) {
  console.error(failure instanceof Error ? failure.message : failure);
  process.exit(1);
}
console.log(`${scenario} ok`);

async function main() {
  if (scenario === "45.1") {
    play([[{ wait: 3000 }, { run: "werk rederive b --confirm a" }, result()]]);
    await serve();
    await decided("a", "me");
    await decided("b", "me", ["a"]);
    await ok(["reopen", "a", "--reason", "invalidated", "--why", "The choice was wrong.", "--actor", "you"]);
    check((await staleIds()).includes("b"), "B is not stale after A was reopened as invalidated");
    // The proposal of an amend is staged on A, which is decided again: only a decided card has an amend.
    await ok(["status", "a", "decided", "--actor", "you"]);
    await ok(["propose", "a", "--why", "The choice now holds."]);
    const started = Date.now();
    const out = await ok(["accept", "a", "--actor", "you"]);
    const took = Date.now() - started;
    check(took < 2500, `werk accept took ${took} ms: it did not end before the reviewer ends (3000 ms script)`);
    check(out.includes("accepted the change to #a"), `accept said: ${out}`);
    const rec = await until(() => liveRecord(), "the live record of the reviewer");
    check(alive(rec.pid), "the reviewer process is not running when accept returns");
    check(reviewerRan().length === 0, "the reviewer had already finished its script when accept returned");
    const launch = await until(() => reviewerLaunches()[0], "a launch record with the role reviewer");
    check(launch.role === "reviewer", "role is not reviewer");
    check(rec.cards.includes("b"), `the live record does not name b: ${JSON.stringify(rec)}`);
    await until(() => !alive(rec.pid), "the reviewer to exit");
    check(reviewerRan().some((r) => r.code === 0), "the confirm command did not end with code 0");
    check(!(await staleIds()).includes("b"), "B is still stale after the reviewer confirmed");
    const { page } = await pageOf("/map/b");
    check((await page.locator('[data-tag="status"]').count()) === 1, "the page of B did not draw its tags");
    check((await page.locator('[data-tag="stale"]').count()) === 0, "the page of B shows a stale tag");
  }
  if (scenario === "45.2") {
    play([[{ wait: 300 }, { run: "werk propose b --why 'A new reason from the reviewer.'" }, result()]]);
    await serve();
    await decided("a", "me");
    await decided("b", "me", ["a"]);
    await ok(["propose", "a", "--why", "A changed reason.", "--actor", "you"]);
    await ok(["accept", "a", "--actor", "you"]);
    check((await staleIds()).includes("b"), "B is not stale after the amend of A");
    const rec = await until(() => liveRecord(), "the live record of the reviewer");
    await until(() => !alive(rec.pid), "the reviewer to exit");
    check(reviewerRan().some((r) => r.code === 0), `the propose command of the reviewer failed: ${JSON.stringify(reviewerRan())}`);
    check((await staleIds()).includes("b"), "B is not stale after the reviewer proposed an amend");
    const { page } = await pageOf("/map/b");
    check((await page.locator('[data-tag="stale"]').count()) === 1, "the page of B shows no stale tag");
    const text = await page.locator("body").innerText();
    console.log(await page.locator('[data-tag="proposed"]').count(), await page.locator('[data-pending], [data-part*=pending]').count());
    const log = readFileSync(join(proj, ".werk", "log.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { type: string; id?: string });
    check(log.filter((e) => e.type === "map:accepted" && e.id === "b").length === 1, "the words of B were accepted without the person");
    const shown = await ok(["show", "b"]);
    check(shown.includes("pending:"), `werk show b has no pending change: ${shown}`);
    check(shown.includes("[-Why of b.-]{+A new reason from the reviewer.+}"), `werk show b does not show the change beside the current words: ${shown}`);
    check((await page.locator('[data-tag="proposed"]').count()) === 1, "the page of B shows no proposed tag");
    check(text.includes("Why of b."), "the page of B does not show the current words");
    check(text.includes("A new reason from the reviewer."), "the page of B does not show the pending change beside the current words");
  }
  if (scenario === "45.3") {
    play([[{ wait: 5000 }, result()]]);
    await serve();
    await decided("a", "me");
    await decided("b", "me", ["a"]);
    await ok(["propose", "a", "--why", "A changed reason.", "--actor", "you"]);
    await ok(["accept", "a", "--actor", "you"]);
    const rec = await until(() => liveRecord(), "the live record of the reviewer");
    const { page } = await pageOf("/map/b");
    const tags = page.locator('[data-row="tags"]');
    check((await tags.locator('[data-tag="stale"]').count()) === 1, "the tag row of B shows no stale tag");
    const review = tags.locator('[data-tag="under-review"]');
    check((await review.count()) === 1, "the tag row of B shows no under-review tag");
    check((await review.locator("[data-review-ring]").count()) === 1, "the under-review tag has no ring");
    const anim = await review.locator("[data-review-ring]").evaluate((e) => getComputedStyle(e).animationName);
    console.log(await review.locator("[data-review-ring]").evaluate((e) => e.className + " | " + getComputedStyle(e).animation + " | " + getComputedStyle(e).width + " | " + document.styleSheets.length + " | " + getComputedStyle(e).borderTopColor));
    check(anim !== "none" && anim !== "", `the ring does not turn (animation-name: ${anim})`);
    // B sits under what: its tile is on the page of what.
    const parent = await pageOf("/map/what");
    const tile = parent.page.locator('[data-tile="b"]');
    check((await tile.count()) >= 1, "the map page of the parent shows no tile of B");
    check((await tile.locator('[data-tag="under-review"]').count()) === 0, "the tile of B shows an under-review tag");
    check((await parent.page.locator('[data-tag="under-review"]').count()) === 0, "the map page shows an under-review tag");
    await until(() => !alive(rec.pid), "the reviewer to exit", 20000);
    await page.reload();
    await page.waitForLoadState("networkidle").catch(() => {});
    check((await page.locator('[data-row="tags"] [data-tag="status"]').count()) === 1, "the reloaded page of B did not draw");
    check((await page.locator('[data-tag="under-review"]').count()) === 0, "the under-review tag is still there after the reviewer exited");
  }
  if (scenario === "45.4") {
    await serve();
    await decided("b", "me");
    const good = await pageOf("/map/b");
    check(good.status === 200, `the page of B has status ${good.status}`);
    const bad = await pageOf("/map/b/extra");
    const text = await bad.page.locator("body").innerText();
    check(/not found/i.test(text), `no not-found message on /map/b/extra: ${text}`);
    check((await bad.page.locator('[data-tag="under-review"]').count()) === 0, "an under-review tag is on the page");
    check(!/under review/i.test(text), "the text under review is on the page");
  }
  if (scenario === "45.5") {
    play([[{ wait: 500 }, result()]]);
    await serve();
    await decided("a", "me");
    await decided("b", "me", ["a"]);
    const r = await werk(["accept", "nothing-here", "--actor", "you"]);
    check(r.code !== 0, "werk accept nothing-here ended with code 0");
    check(/nothing-here/.test(r.err + r.out), `the error does not name the card: ${r.err}${r.out}`);
    console.log(r.err + r.out);
    await Bun.sleep(1000);
    check(reviewerLaunches().length === 0, "a reviewer process started");
    check(!existsSync(join(proj, ".werk", "review-live.json")), "a review record was written");
    const { page } = await pageOf("/map/b");
    check((await page.locator('[data-tag="under-review"]').count()) === 0, "a card is marked under review");
  }
}
