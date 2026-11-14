// v0/31 steps: the accept of an amend starts one background reviewer. The command line and a real server
// run on a copy of the base project, with the checkout's fake agent as the reviewer.
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { chromium, type Page } from "@playwright/test";

const root = process.env.WERK_ROOT as string;
const scenario = process.argv[2] as string;
const main = `${root}/server/cli/main.ts`;
const scratch = mkdtempSync(join(tmpdir(), "werk-t31-"));
const script = join(scratch, "script.json");
const env = {
  ...process.env,
  PATH: [`${root}/test/fake-bin`, ...(process.env.PATH ?? "").split(delimiter)].join(delimiter),
  WERK_AGENT_SCRIPT: script,
};

function run(...args: string[]) {
  const r = Bun.spawnSync([process.execPath, main, ...args], { cwd: process.cwd(), env });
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
function decide(id: string, who = "me") {
  werk("who", id, who);
  werk("add", `${id}:opt0`, "--kind", "option", "--title", `Other way of ${id}`, "--why_not", "Weighed and lost.");
  werk("link", `${id}:opt0`, id, "--type", "alternative_to");
  werk("accept", `${id}:opt0`, "--actor", "you");
  werk("kill", id, "--form", "manual", "--text", "a test");
  werk("status", id, "decided");
}
const dep = (from: string, to: string) =>
  werk("link", from, to, "--type", "depends_on", "--why", `${from} takes from ${to}`);
const reviewer = (...replies: unknown[][]) =>
  writeFileSync(script, JSON.stringify({ roles: { reviewer: { replies } } }));
const records = (): { type: string; role: string; text?: string; code?: number }[] =>
  existsSync(`${script}.launches.jsonl`)
    ? readFileSync(`${script}.launches.jsonl`, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l))
    : [];
const reviewLog = () => {
  const p = join(process.cwd(), ".werk", "reviews.log");
  return existsSync(p) ? readFileSync(p, "utf8") : "";
};
async function until(done: () => boolean, what: string) {
  for (let i = 0; i < 300; i++) {
    if (done()) return;
    await Bun.sleep(50);
  }
  throw new Error(`FAIL: timed out waiting for ${what}`);
}
const exits = () => (reviewLog().match(/"werk_exit"/g) ?? []).length;
const ranCount = () => records().filter((r) => r.type === "run").length;

/** B decided by `who`; each id in `deps` is a decided card that depends on B; a pending amend sits on B. */
function mapWith(deps: string[], bWho = "you", extra: (() => void)[] = []) {
  card("b", "Basis B");
  decide("b", bWho);
  for (const id of deps) {
    card(id, `Card ${id.toUpperCase()}`);
    dep(id, "b");
  }
  for (const f of extra) f();
  for (const id of deps) decide(id, id === "c" ? cWho : "me");
  werk("propose", "b", "--who", "me", "--why", "The seller decides.");
}
let cWho = "me";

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
    env,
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
const tags = async (page: Page) =>
  (await page.locator('[data-part="hero"] [data-part="tags"] > *').allInnerTexts()).map((t) => t.trim());

let failure: unknown;
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
try {
  if (scenario === "31.1") {
    mapWith(["c", "k"]);
    reviewer([{ run: { command: `sleep 2; touch ${join(scratch, "done")}` } }]);
    const accepted = run("accept", "b", "--actor", "you");
    check(accepted.code === 0, `accept exit ${accepted.code}: ${accepted.out}${accepted.err}`);
    check(!existsSync(join(scratch, "done")), "the accept returned before the reviewer finished");
    const shown = werk("show", "b");
    check(shown.includes("The seller decides."), `B shows the accepted words: ${shown}`);
    check(!shown.includes("{+"), `B shows no pending diff: ${shown}`);
    for (const id of ["c", "k"]) {
      const s = werk("stale", id);
      check(/STALE from #b, amended/.test(s), `${id} stale: ${s}`);
    }
    await until(() => existsSync(join(scratch, "done")), "the reviewer to finish");
    await until(() => exits() >= 1, "the reviewer to end");
    const launches = records().filter((r) => r.type === "launch");
    check(launches.length === 1, `one launch, saw ${launches.length}`);
    check(launches[0]?.role === "reviewer", `role reviewer, saw ${launches[0]?.role}`);
    const prompt = records().find((r) => r.type === "message")?.text ?? "";
    check(prompt.includes("#c") && prompt.includes("#k"), `prompt names c and k: ${prompt}`);
  } else if (scenario === "31.2") {
    card("d", "Basis D");
    decide("d");
    mapWith(["c"], "you", [() => dep("c", "d")]);
    reviewer([{ run: { command: "werk rederive c --confirm b,d" } }]);
    const accepted = run("accept", "b", "--actor", "you");
    check(accepted.code === 0, `accept exit ${accepted.code}: ${accepted.out}${accepted.err}`);
    await until(() => ranCount() >= 1, "the reviewer's confirm");
    const ran = records().find((r) => r.type === "run");
    check(ran?.code === 0, `rederive exit: ${JSON.stringify(ran)}`);
    await until(() => exits() >= 1, "the reviewer to end");
    check(werk("stale", "c").trim() === "nothing is marked", `c still marked: ${werk("stale", "c")}`);
    const port = await freePort();
    browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
    await startServer(port);
    await open(page, `http://127.0.0.1:${port}`, "c");
    const t = await tags(page);
    check(t.includes("decided"), `page shows decided: ${t}`);
    check(!t.includes("stale"), `page shows no stale mark: ${t}`);
    check((await page.locator('[data-part="proposal"], [data-proposal]').count()) === 0, "no pending proposal on the page");
  } else if (scenario === "31.3") {
    cWho = "you";
    card("e", "Card E");
    mapWith(["c"]);
    dep("e", "c");
    decide("e");
    const before = werk("show", "c");
    reviewer([{ run: { command: 'werk propose c --why "Reviewed wording."' } }], [{ run: { command: "true" } }]);
    const accepted = run("accept", "b", "--actor", "you");
    check(accepted.code === 0, `accept exit ${accepted.code}: ${accepted.out}${accepted.err}`);
    await until(() => ranCount() >= 1, "the reviewer's proposal");
    await until(() => exits() >= 1, "the reviewer to end");
    const shown = werk("show", "c");
    check(shown.includes("{+Reviewed wording.+}"), `pending proposal in show: ${shown}`);
    check(shown.includes("Body of c.") && shown.includes("Card C"), `current words stay: ${shown}`);
    check(shown.includes("Why of c."), `current why stays: ${shown}`);
    check(/STALE from #b, amended/.test(werk("stale", "c")), "c keeps its stale mark");
    check(before.includes("Why of c."), "setup sanity");
    const port = await freePort();
    browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
    await startServer(port);
    await open(page, `http://127.0.0.1:${port}`, "c");
    const text = await page.locator('[data-view="card"]').innerText();
    check(text.includes("Reviewed wording."), `page shows the proposed words: ${text}`);
    check(text.includes("Why of c."), `page shows the current words: ${text}`);
    check((await tags(page)).includes("stale"), `page keeps stale on c: ${await tags(page)}`);
    const acceptedC = run("accept", "c", "--actor", "you");
    check(acceptedC.code === 0, `accept c exit: ${acceptedC.out}${acceptedC.err}`);
    check(werk("stale", "c").trim() === "nothing is marked", `c mark clears: ${werk("stale", "c")}`);
    check(/STALE from #c, amended/.test(werk("stale", "e")), `e marked: ${werk("stale", "e")}`);
    await until(() => exits() >= 2, "the second reviewer to end");
  } else if (scenario === "31.4") {
    cWho = "me";
    mapWith(["c"]);
    reviewer([{ ask: { id: "ask-1", tool: "WebFetch", input: {} } }]);
    const accepted = run("accept", "b", "--actor", "you");
    check(accepted.code === 0, `accept exit ${accepted.code}: ${accepted.out}${accepted.err}`);
    check(accepted.err === "", `no question on the command line: ${accepted.err}`);
    check(!accepted.out.includes("?"), `no question in the output: ${accepted.out}`);
    await until(() => exits() >= 1, "the reviewer to end without an answer");
    const log = reviewLog();
    check(log.includes('"werk_denied"') && log.includes("WebFetch"), `the output file holds the denial: ${log}`);
    check(log.includes('"is_error":true'), `the tool result is an error: ${log}`);
    const port = await freePort();
    browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
    await startServer(port);
    await open(page, `http://127.0.0.1:${port}`, "c");
    check(
      (await page.locator('[role="dialog"], [data-part="ask"], [data-ask]').count()) === 0,
      "no question in the page",
    );
  } else if (scenario === "31.5") {
    reviewer([{ run: { command: "true" } }]);
    werk("add", "g", "--title", "G", "--why", "Why of g.", "--parent", "what");
    check(run("accept", "g", "--actor", "you").code === 0, "the ghost accepts");
    card("o", "Open card");
    werk("propose", "o", "--why", "Other.");
    const a = run("accept", "o", "--actor", "you");
    check(a.code === 0, `the change accepts: ${a.out}${a.err}`);
    check(werk("stale").trim() === "nothing is marked", `a card is marked: ${werk("stale")}`);
    await Bun.sleep(1000);
    check(records().filter((r) => r.type === "launch").length === 0, `a reviewer launched: ${JSON.stringify(records())}`);
    check(!reviewLog().includes("werk_exit"), "no review output");
  } else throw new Error(`unknown scenario ${scenario}`);
  console.log(`ok ${scenario}`);
} catch (e) {
  failure = e;
} finally {
  await browser?.close();
  server?.kill();
}
if (failure) {
  console.log(String((failure as Error).stack ?? failure));
  process.exit(1);
}
process.exit(0);
