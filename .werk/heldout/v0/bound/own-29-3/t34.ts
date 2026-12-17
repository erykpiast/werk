// v0/34 browser steps: a real server on a copy of the base project, a held-out chat agent that asks
// questions, Playwright pages.
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { chromium, type Page } from "@playwright/test";

const root = process.env.WERK_ROOT as string;
const work = process.env.WERK_WORK as string;
const scenario = process.argv[2] as string;
const here = `${root}/.werk-heldout`;
const main = `${root}/server/cli/main.ts`;
const dir = mkdtempSync(join(tmpdir(), "t34-"));
const kind: Record<string, string> = {
  "34.1": "single",
  "34.2": "single",
  "34.3": "two",
  "34.4": "rule",
  "34.5": "form",
};
const env = {
  ...process.env,
  PATH: [`${here}/t34-bin`, ...(process.env.PATH ?? "").split(delimiter)].join(delimiter),
  WERK_T34_DIR: dir,
  WERK_T34_SCENARIO: kind[scenario] ?? "single",
};
const T = 10000;

type Rec = {
  type: string;
  launch: number;
  id?: string;
  args?: string[];
  text?: string;
  behavior?: string;
  message?: string;
};
const records = (): Rec[] =>
  existsSync(`${dir}/launches.jsonl`)
    ? readFileSync(`${dir}/launches.jsonl`, "utf8")
        .split("\n")
        .filter((l) => l.trim() !== "")
        .map((l) => JSON.parse(l) as Rec)
    : [];
const of = (type: string) => records().filter((r) => r.type === type);
const waitFor = async (what: string, ok: () => boolean) => {
  for (let i = 0; i < 100 && !ok(); i++) await Bun.sleep(100);
  check(ok(), what);
};
const askLines = () =>
  existsSync(`${work}/.werk/chat/asks.jsonl`)
    ? readFileSync(`${work}/.werk/chat/asks.jsonl`, "utf8")
        .split("\n")
        .filter((l) => l.trim() !== "")
        .map((l) => JSON.parse(l) as { decision: string; rules: string[]; tool: string })
    : [];

async function freePort(): Promise<number> {
  const s = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  const p = s.port;
  s.stop(true);
  return p;
}
let server: ReturnType<typeof Bun.spawn> | undefined;
async function startServer(port: number): Promise<void> {
  server = Bun.spawn([process.execPath, main, "serve", "--dev", "--port", String(port)], {
    cwd: work,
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
function check(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`FAIL: ${msg}`);
}
async function send(page: Page, text: string) {
  const composer = page.getByRole("textbox", { name: "Message" });
  await composer.fill(text);
  await composer.press("Enter");
}
const asksOn = (page: Page) => page.locator('[data-part="ask"]');
const bar = (page: Page) => page.locator('[data-part="ask-bar"]');
const open = async (page: Page, base: string) => {
  await page.goto(`${base}/v/map/what`);
  await page.getByRole("textbox", { name: "Message" }).waitFor();
};
const gone = async (page: Page, what: string) => {
  await asksOn(page)
    .first()
    .waitFor({ state: "detached", timeout: T })
    .catch(() => check(false, what));
};
const answer = async (base: string, id: string, decision: string) =>
  fetch(`${base}/api/chat/answer`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ id, decision }),
  });

const port = await freePort();
const base = `http://127.0.0.1:${port}`;
const browser = await chromium.launch();
let failure: unknown;
try {
  const context = await browser.newContext({ viewport: { width: 1200, height: 800 } });
  const page = await context.newPage();
  await startServer(port);
  await open(page, base);

  if (scenario === "34.1") {
    const second = await context.newPage();
    await open(second, base);
    await send(page, "Run it");
    for (const p of [page, second]) {
      await bar(p).waitFor({ timeout: T });
      check((await p.locator('[data-part="ask-tool"]').innerText()) === "Bash", "tool name Bash");
      check(
        (await p.locator('[data-part="ask-call"] code').innerText()).includes("curl example.com"),
        "the whole call as code",
      );
      check(
        (await p.locator('[data-part="ask-reason"]').innerText()).includes("A network call"),
        "the reason",
      );
      check((await p.getByRole("button", { name: "Allow once" }).count()) === 1, "Allow once");
      check((await p.getByRole("button", { name: "Deny" }).count()) === 1, "Deny");
      check(
        (await p.getByRole("button", { name: /Always allow/ }).count()) === 0,
        "no Always allow",
      );
    }
    await page.getByRole("button", { name: "Allow once" }).click();
    await gone(page, "the question stays on page 1");
    await gone(second, "the question stays on page 2");
    await waitFor("the call ran", () => of("ran").length === 1);
    await page.locator('[data-part="turn-end"]').waitFor({ timeout: T });
    await page
      .locator('[data-part="reply"]', { hasText: "Turn goes on" })
      .first()
      .waitFor({ timeout: T });
    const third = await context.newPage();
    await open(third, base);
    await third.locator('[data-part="message"]').first().waitFor({ timeout: T });
    await Bun.sleep(500);
    check((await asksOn(third).count()) === 0, "a later page shows no open question");
  } else if (scenario === "34.2") {
    await send(page, "Run it");
    await bar(page).waitFor({ timeout: T });
    const id = (await page.locator('[data-part="ask"]').first().getAttribute("data-ask")) as string;
    const fresh = await context.newPage();
    await open(fresh, base);
    await bar(fresh).waitFor({ timeout: T });
    check(
      (await fresh.locator('[data-part="ask-call"] code').innerText()).includes("curl"),
      "call",
    );
    await fresh.getByRole("button", { name: "Deny" }).click();
    await gone(fresh, "gone on the new page");
    await gone(page, "gone on the first page");
    const again = await answer(base, id, "allow");
    check(again.status >= 400 && again.status < 500, `second answer refused: ${again.status}`);
    const again2 = await answer(base, id, "deny");
    check(again2.status >= 400 && again2.status < 500, `second deny refused: ${again2.status}`);
    await Bun.sleep(700);
    check(of("ran").length === 0, "the call did not run");
    check(of("answer").length === 1, `one answer reached the agent: ${of("answer").length}`);
    check(of("answer")[0]?.behavior === "deny", "the answer is a deny");
  } else if (scenario === "34.3") {
    await send(page, "Run two");
    await asksOn(page).nth(1).waitFor({ timeout: T });
    check((await asksOn(page).count()) === 2, "two questions stacked");
    const composer = page.getByRole("textbox", { name: "Message" });
    await composer.fill("draft text");
    await composer.focus();
    await page.keyboard.press("Escape");
    await waitFor("q1 answered", () => of("answer").some((a) => a.id === "q1"));
    check(
      of("answer").find((a) => a.id === "q1")?.behavior === "deny",
      "the first question is denied",
    );
    await page.locator('[data-ask="q1"]').waitFor({ state: "detached", timeout: T });
    check((await page.locator('[data-ask="q2"]').count()) === 1, "the second stays");
    check(!of("answer").some((a) => a.id === "q2"), "q2 not answered yet");
    await composer.focus();
    await page.keyboard.press("Meta+Enter");
    await waitFor("q2 answered", () => of("answer").some((a) => a.id === "q2"));
    check(of("answer").find((a) => a.id === "q2")?.behavior === "allow", "q2 allowed");
    await page.locator('[data-ask="q2"]').waitFor({ state: "detached", timeout: T });
    await Bun.sleep(500);
    check(of("message").length === 1, `no message sent: ${of("message").length}`);
    check((await page.locator('[data-part="message"]').count()) === 1, "one message in the pane");
  } else if (scenario === "34.4") {
    await send(page, "Run it");
    await bar(page).waitFor({ timeout: T });
    const always = page.getByRole("button", { name: /Always allow/ });
    check((await always.innerText()).includes("Bash(curl:*)"), "rule on the button");
    await always.click();
    await gone(page, "the question stays");
    await waitFor("the call ran", () => of("ran").length === 1);
    await page.locator('[data-part="turn-end"]').waitFor({ timeout: T });
    const allow = JSON.parse(readFileSync(`${work}/.werk/chat/allow.json`, "utf8"));
    check(
      JSON.stringify(allow.chat?.rules) === JSON.stringify(["Bash(curl:*)"]),
      `allow file: ${JSON.stringify(allow)}`,
    );
    let lines = askLines();
    check(lines.length === 1, `one ask line: ${lines.length}`);
    check(lines[0]?.decision === "always", "decision always");
    check(JSON.stringify(lines[0]?.rules) === JSON.stringify(["Bash(curl:*)"]), "rules in the log");
    const first = of("launch")[0];
    check(!(first?.args ?? []).join(" ").includes("curl"), "launch 1 had no stored rule");
    // The agent restarts: a changed effort makes a new agent for the same conversation.
    const effort = page.locator('[data-row="chat-header"]').getByLabel("Effort");
    await effort.and(page.locator(":enabled")).waitFor({ timeout: T });
    await effort.selectOption("low");
    await send(page, "Run it again");
    await waitFor("a second launch", () => of("launch").length >= 2);
    const second = of("launch")[1];
    const allowed = second?.args?.[(second.args?.indexOf("--allowedTools") ?? -2) + 1] ?? "";
    check(allowed.split(",").includes("Bash(curl:*)"), `launch 2 allows the rule: ${allowed}`);
    check(allowed.split(",").filter((x) => x === "Bash(curl:*)").length === 1, "rule once");
    await bar(page).waitFor({ timeout: T });
    await page.getByRole("button", { name: "Deny" }).click();
    await gone(page, "the second question stays");
    await waitFor("two ask lines", () => askLines().length === 2);
    lines = askLines();
    check(lines[0]?.decision === "always" && lines[1]?.decision === "deny", JSON.stringify(lines));
    const after = JSON.parse(readFileSync(`${work}/.werk/chat/allow.json`, "utf8"));
    check(after.chat?.rules?.length === 1, "the rule is stored once");
  } else if (scenario === "34.5") {
    await send(page, "Ask me");
    const form = page.locator('[data-part="ask-form"]');
    await form.waitFor({ timeout: T });
    const text = await form.innerText();
    for (const w of ["A. File", "One file", "B. Database", "Many rows", "Other", "Which store?"])
      check(text.includes(w), `the form shows ${w}: ${text}`);
    check((await page.getByRole("button", { name: "Submit answer" }).count()) === 1, "Submit");
    check((await page.getByRole("button", { name: "Decline" }).count()) === 1, "Decline");
    await form.getByLabel(/B\. Database/).check();
    const other = form.getByLabel(/Other answer/);
    await other.fill("typed words");
    // The page redraws: the agent keeps sending events and the window changes size.
    await page.setViewportSize({ width: 1100, height: 760 });
    await Bun.sleep(2800);
    check(await form.getByLabel(/B\. Database/).isChecked(), "the pick stays");
    check(
      (await other.inputValue()) === "typed words",
      `the text stays: ${await other.inputValue()}`,
    );
    await other.fill("");
    await page.getByRole("button", { name: "Submit answer" }).click();
    await waitFor("the agent got an answer", () => of("answer").length === 1);
    check(
      of("answer")[0]?.message === 'For "Which store?": Database',
      `answer line: ${JSON.stringify(of("answer")[0])}`,
    );
    await page.locator('[data-part="turn-end"]').waitFor({ timeout: T });
    check((await page.locator('[data-part="error"]').count()) === 0, "no error shown");
    check(
      !(await page.locator('[data-part="turn-end"]').innerText()).includes("error"),
      "no error",
    );
    const lines = askLines();
    check(lines.length === 1 && lines[0]?.decision === "answer", JSON.stringify(lines));
  } else {
    throw new Error(`unknown scenario ${scenario}`);
  }
} catch (e) {
  failure = e;
} finally {
  await browser.close();
  server?.kill();
}
if (failure) {
  console.log(String((failure as Error).stack ?? failure));
  process.exit(1);
}
process.exit(0);
