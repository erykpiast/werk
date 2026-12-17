// v0/44 steps: accepting and removing on the map page in a real browser, on a copy of the base project, served by the checkout's own core.
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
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
const run = (args: string[]) => {
  const r = Bun.spawnSync([process.execPath, cli, ...args], { cwd: work, env: process.env, stdout: "pipe", stderr: "pipe" });
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
};
const sh = (args: string[]): string => {
  const r = run(args);
  if (r.code !== 0) throw new Error(`FAIL: werk ${args.join(" ")} exit ${r.code}: ${r.out}${r.err}`);
  return r.out;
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

const scratch = mkdtempSync(join(tmpdir(), "werk-b44-"));
const dist = join(scratch, "dist");
const built = Bun.spawnSync([join(root, "node_modules/.bin/vite"), "build", "--config", join(here, "b43_vite.config.ts")], {
  cwd: here,
  env: { ...process.env, WERK_HELDOUT_DIST: dist },
  stdout: "pipe",
  stderr: "pipe",
});
check(built.exitCode === 0, `client build failed: ${built.stdout}${built.stderr}`);

// The chat agent is the checkout's fake agent: it answers every message with one short reply and names its session.
const agentScript = join(scratch, "agent.json");
const reply = (n: number) => [
  { event: { type: "assistant", session_id: "fake-session", message: { id: `m${n}`, content: [{ type: "text", text: "ok" }] } } },
  { event: { type: "result", session_id: "fake-session", is_error: false, duration_ms: 100, total_cost_usd: 0.01 } },
];
writeFileSync(agentScript, JSON.stringify({ roles: { chat: { replies: [1, 2, 3, 4, 5, 6].map(reply) } } }));

let server: ReturnType<typeof Bun.spawn> | undefined;
let url = "";
async function startServer(): Promise<void> {
  const fake = join(root, "testing/fake-agent/bin/claude");
  const proc = Bun.spawn([process.execPath, join(here, "b44_core.ts"), work, dist, fake], {
    cwd: work,
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env, WERK_FAKE_SCRIPT: agentScript },
  });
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

/** A real card: added, then accepted by the person. */
const card = (id: string, title: string, parent: string, extra: string[] = []) => {
  sh(["add", id, "--title", title, "--why", `Why of ${id}.`, "--parent", parent, ...extra]);
  sh(["accept", id, "--actor", "you"]);
};
/** A decided card: who decides, the statement that no option was weighed, a kill criterion. */
const decide = (id: string) => {
  sh(["edit", id, "--who", "you", "--unchallenged", "no other way was weighed", "--actor", "you"]);
  sh(["kill", id, "--form", "revisit", "--actor", "you"]);
  sh(["status", id, "decided", "--actor", "you"]);
};
const chatFile = join(work, ".werk", "chat", "chat.jsonl");
/** Puts an earlier exchange in the chat log, as the chat service writes it. */
function seedChat(agentText: string) {
  mkdirSync(join(work, ".werk", "chat"), { recursive: true });
  const at = "2026-01-01T00:00:00.000Z";
  const line = (speaker: string, text: string) => `${JSON.stringify({ speaker, at, session: "s0", kind: "spoken", text, turn: "t0" })}\n`;
  appendFileSync(chatFile, line("person", "What is next?") + line("agent", agentText));
}
const chatLines = (): Record<string, any>[] =>
  existsSync(chatFile)
    ? readFileSync(chatFile, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l) as Record<string, any>)
    : [];
const warning = (page: Page) => page.locator('[data-slot="map-warning"]');
const messages = (page: Page) => page.locator('aside[data-pane="right"] [data-role="message"]');
const waitChat = (page: Page) => page.locator('aside[data-pane="right"] [data-state="turns"]').waitFor({ timeout: T });
const noWarning = async (page: Page) => check(!(await warning(page).isVisible()), `a warning shows: ${await warning(page).innerText()}`);

let debugPage: Page | undefined;
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
let failure: unknown;
try {
  await startServer();
  if (scenario === "44.1") {
    card("checkout", "Checkout", "what");
    sh(["add", "retry", "--title", "Retry failed payments", "--why", "A failed payment is tried again.", "--parent", "checkout"]);
    check(/proposed/.test(sh(["show", "retry"])), "retry is not a ghost");
  } else if (scenario === "44.2") {
    card("pricing", "Pricing", "what");
    card("billing", "Billing rules", "pricing");
    for (const c of ["inv", "tax", "refund"]) card(c, `Rule ${c}`, "billing");
  } else if (scenario === "44.3") {
    const body = ["Old first paragraph about plans.", "Old second paragraph about writers.", "Old third paragraph about lists."].join("\n\n");
    card("plan", "Plan writers list decisions", "what", ["--body", body]);
    const ops = [
      { tag: "elaborated", old: "Old first paragraph about plans.", new: "Brand new opening that says something else entirely." },
      { tag: "elaborated", old: "Old second paragraph about writers.", new: "Different middle thought nobody wrote before." },
      { tag: "elaborated", old: "Old third paragraph about lists.", new: "Final closing remark with fresh wording only." },
    ];
    sh(["propose", "plan", "--ops", JSON.stringify(ops)]);
    check(/proposed|pending/i.test(sh(["show", "plan"])), "plan shows no pending edit");
  } else if (scenario === "44.4") {
    // A decided card cannot lack a kill criterion: the log refuses a clear on it, and sets aside a decided line that lacks one. The refusal that the map can
    // reach for a decided card is a fact that the amend loses, so the card is decided by "me", and the pending edit hands the decision to "you" with no option weighed.
    card("board", "A ticket board is a view beside the map", "what");
    sh(["edit", "board", "--who", "me", "--actor", "you"]);
    sh(["kill", "board", "--form", "revisit", "--actor", "you"]);
    sh(["status", "board", "decided", "--actor", "you"]);
    sh(["propose", "board", "--why", "A new reason that waits for the person.", "--who", "you"]);
    check(/status: decided/.test(sh(["show", "board"])), "board is not decided");
    seedChat("Ready when you are.");
  } else if (scenario === "44.5") {
    card("p", "Parent", "what");
    for (const c of ["x", "y", "z"]) {
      card(c, `Card ${c}`, "p");
      sh(["propose", c, "--why", `New reason of ${c}.`]);
    }
    seedChat("The edits wait.\n\nNext: accept #x and #y.");
  } else throw new Error(`FAIL: no scenario ${scenario}`);

  browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const page = await context.newPage();
  debugPage = page;

  if (scenario === "44.1") {
    await page.goto(`${url}/map/checkout`);
    const wrap = page.locator('[data-tile-wrap="retry"]');
    await wrap.waitFor({ timeout: T });
    check((await wrap.locator("[data-accept]").count()) === 1, "the ghost has no ✓");
    check((await wrap.locator("[data-remove-open]").count()) === 0, "the ghost has a ✕");
    const box = await wrap.boundingBox();
    const ab = await wrap.locator("[data-accept]").boundingBox();
    check(box && ab && ab.x > box.x + box.width / 2 && ab.y < box.y + box.height / 2, "the ✓ is not in the top right of the ghost");
    check((await wrap.locator('[data-tag="proposed"]').count()) === 1, "the ghost shows no proposed badge");
    await wrap.locator("[data-accept]").click();
    await page.locator('[data-tile-wrap="retry"]').waitFor({ state: "detached", timeout: T });
    const tile = page.locator('[data-tile="retry"]');
    await tile.waitFor({ timeout: T });
    check((await tile.getAttribute("data-ghost")) === null, "the tile is still a ghost");
    check((await page.locator('[data-tile="retry"] [data-tag="proposed"]').count()) === 0, "the tile shows a proposed badge");
    check((await page.locator('[data-accept="retry"]').count()) === 0, "a ✓ is left");
    check((await tile.innerText()).includes("Retry failed payments"), "the tile has no title");
    check((await tile.innerText()).length > 0, "tile empty");
    // The card is real: its page has a ✕ in the hero corner and no ✓ and no proposed badge.
    await tile.click();
    const hero = page.locator('[data-hero="retry"]');
    await hero.waitFor({ timeout: T });
    check((await hero.locator("[data-remove-open]").count()) === 1, "the real card shows no ✕ in its hero");
    check((await hero.locator("[data-accept]").count()) === 0, "the real card shows a ✓");
    check((await hero.locator('[data-tag="proposed"]').count()) === 0, "the real card shows a proposed badge");
    check(/parent: #checkout\b/.test(sh(["show", "retry"])), `retry is not under checkout: ${sh(["show", "retry"])}`);
    check(!/status: proposed/.test(sh(["show", "retry"])), "retry is still proposed");
    await noWarning(page);
  } else if (scenario === "44.2") {
    await page.goto(`${url}/map/billing`);
    const hero = page.locator('[data-hero="billing"]');
    await hero.waitFor({ timeout: T });
    const confirm = hero.locator('[data-confirm="remove"]');
    check(!(await confirm.isVisible()), "the confirmation shows before the click");
    await hero.locator("[data-remove-open]").click();
    await confirm.waitFor({ state: "visible", timeout: T });
    const buttons = confirm.getByRole("button");
    const texts = (await buttons.allTextContents()).map((s) => s.trim());
    check(texts.length === 3, `three answers: ${JSON.stringify(texts)}`);
    const sub = confirm.locator('[data-remove-do="subtree"]');
    const up = confirm.locator('[data-remove-do="reparent"]');
    check((await confirm.locator("[data-remove-cancel]").count()) === 1, "no cancel answer");
    const subText = (await sub.innerText()).toLowerCase();
    check(/subtree/.test(subText) && /4/.test(subText), `the subtree answer shows no count: ${subText}`);
    const upText = await up.innerText();
    check(/pricing/i.test(upText) || /#pricing/.test(upText), `the move-up answer does not name Pricing: ${upText}`);
    check(/3/.test(upText), `the move-up answer shows no child count: ${upText}`);
    // The confirmation is inside the card.
    const hb = await hero.boundingBox();
    const cb = await confirm.boundingBox();
    check(hb && cb && cb.y >= hb.y && cb.y + cb.height <= hb.y + hb.height + 1, "the confirmation is not inside the card");
    await up.click();
    for (let i = 0; i < 100 && run(["show", "billing"]).code === 0; i++) await Bun.sleep(100);
    check(run(["show", "billing"]).code !== 0, "billing is still in the map");
    for (const c of ["inv", "tax", "refund"]) {
      const shown = run(["show", c]);
      check(shown.code === 0 && /parent: #pricing\b/.test(shown.out), `${c} is not directly under pricing: ${shown.out}${shown.err}`);
    }
    await page.goto(`${url}/map/pricing`);
    for (const c of ["inv", "tax", "refund"]) await page.locator(`[data-tile="${c}"]`).waitFor({ timeout: T });
    check((await page.locator('[data-tile="billing"]').count()) === 0, "billing still shows as a tile");
  } else if (scenario === "44.3") {
    await page.goto(`${url}/map/plan`);
    const hero = page.locator('[data-hero="plan"]');
    await hero.waitFor({ timeout: T });
    const sw = hero.locator('[data-switch="reading"]');
    const names = (await sw.getByRole("button").allTextContents()).map((s) => s.trim());
    check(JSON.stringify(names) === JSON.stringify(["Before", "Changes", "After"]), `switch: ${JSON.stringify(names)}`);
    check((await hero.getAttribute("data-reading")) === "after", `opens on ${await hero.getAttribute("data-reading")}`);
    const after = hero.locator('[data-reading-panel="after"]');
    const changes = hero.locator('[data-reading-panel="changes"]');
    const before = hero.locator('[data-reading-panel="before"]');
    check(await after.isVisible(), "the After panel is hidden");
    check(!(await changes.isVisible()) && !(await before.isVisible()), "another reading shows with After");
    const blocks = after.locator('[data-block="after"]');
    check((await blocks.count()) === 3, `three paragraphs: ${await blocks.count()}`);
    for (let i = 0; i < 3; i++) check((await blocks.nth(i).getAttribute("data-bar")) !== null, `paragraph ${i + 1} has no bar`);
    const afterText = await after.innerText();
    for (const t of ["Brand new opening", "Different middle thought", "Final closing remark"]) check(afterText.includes(t), `After lacks "${t}"`);
    check((await after.locator("ins, del").count()) === 0, "After shows marked text");
    await hero.locator('[data-reading-pick="changes"]').click();
    check((await hero.getAttribute("data-reading")) === "changes", "Changes did not open");
    check(await changes.isVisible(), "the Changes panel is hidden");
    check(!(await after.isVisible()) && !(await before.isVisible()), "another reading shows with Changes");
    const del = changes.locator("del");
    const ins = changes.locator("ins");
    check((await del.count()) > 0 && (await ins.count()) > 0, `Changes lacks struck or marked words: del ${await del.count()} ins ${await ins.count()}`);
    const struck = await del.evaluateAll((els) => els.map((e) => getComputedStyle(e).textDecorationLine));
    check(struck.every((s) => s.includes("line-through")), `old text is not struck: ${struck}`);
    const delText = (await del.allTextContents()).join(" ");
    check(/Old|paragraph/.test(delText), `the struck text is not the old text: ${delText}`);
    await hero.locator('[data-reading-pick="before"]').click();
    check((await hero.getAttribute("data-reading")) === "before", "Before did not open");
    check(await before.isVisible(), "the Before panel is hidden");
    const beforeText = await before.innerText();
    for (const t of ["Old first paragraph about plans.", "Old second paragraph about writers.", "Old third paragraph about lists."])
      check(beforeText.includes(t), `Before lacks "${t}"`);
    check(!/Brand new opening/.test(beforeText), "Before shows new text");
    await page.reload();
    await page.locator('[data-hero="plan"]').waitFor({ timeout: T });
    const reading = await page.locator('[data-hero="plan"]').getAttribute("data-reading");
    check(reading === "before", `after the reload the card is on ${reading}, not Before`);
    check(await page.locator('[data-hero="plan"] [data-reading-panel="before"]').isVisible(), "after the reload the Before panel is hidden");
  } else if (scenario === "44.4") {
    await page.goto(`${url}/map/board`);
    const hero = page.locator('[data-hero="board"]');
    await hero.waitFor({ timeout: T });
    await waitChat(page);
    check((await hero.getAttribute("data-pending")) === "words", "the card shows no pending edit");
    const before = await messages(page).count();
    await hero.locator("[data-accept]").click();
    await page.waitForFunction(
      (n) => document.querySelectorAll('aside[data-pane="right"] [data-role="message"]').length > n,
      before,
      { timeout: T },
    );
    const last = messages(page).last();
    const text = await last.innerText();
    check(/#?board\b/.test(text), `the message does not name the card: ${text}`);
    check(/missing|does not hold|cannot be decided/i.test(text), `the message holds no refusal: ${text}`);
    check(/refused/i.test(text), `the message does not say it is a refusal: ${text}`);
    await noWarning(page);
    check((await page.locator('[data-hero="board"]').getAttribute("data-pending")) === "words", "the card lost its pending edit");
    check((await page.locator('[data-hero="board"] [data-accept]').count()) === 1, "the card has no ✓ left");
    check(/pending/i.test(sh(["show", "board"])) || /proposed/i.test(sh(["show", "board"])), "the pending edit is gone from the map");
  } else if (scenario === "44.5") {
    await page.goto(`${url}/map/p`);
    await waitChat(page);
    const start = await messages(page).count();
    const settle = async () => {
      await Bun.sleep(1500);
    };
    const open = async (id: string) => {
      await page.locator(`[data-tile="${id}"]`).click();
      await page.locator(`[data-hero="${id}"]`).waitFor({ timeout: T });
    };
    const accept = async (id: string) => {
      await page.locator(`[data-hero="${id}"] [data-accept]`).click();
      await page.locator(`[data-hero="${id}"][data-pending]`).waitFor({ state: "detached", timeout: T });
    };
    const personLines = () => chatLines().filter((l) => l.speaker === "person" && l.kind === "spoken").length;
    const startLines = personLines();
    await open("x");
    await accept("x");
    await settle();
    check((await messages(page).count()) === start, `the chat got a message after #x: ${await messages(page).count()} vs ${start}`);
    check(personLines() === startLines, "the chat log got a message after #x");
    await page.goBack();
    await page.locator('[data-tile="y"]').waitFor({ timeout: T });
    await open("y");
    await accept("y");
    await page.waitForFunction(
      (n) => document.querySelectorAll('aside[data-pane="right"] [data-role="message"]').length > n,
      start,
      { timeout: T },
    );
    const sent = messages(page).last();
    check((await sent.innerText()).trim() === "accepted #x, #y", `the chat shows "${await sent.innerText()}"`);
    for (let i = 0; i < 100 && !chatLines().some((l) => l.kind === "tooling" && /sent by the map/.test(l.text)); i++) await Bun.sleep(100);
    const lines = chatLines();
    const tool = lines.find((l) => l.kind === "tooling" && /sent by the map/.test(l.text));
    check(tool, `the chat log does not record that the map sent it: ${JSON.stringify(lines.slice(-4))}`);
    check(lines.some((l) => l.speaker === "person" && l.kind === "spoken" && l.text === "accepted #x, #y"), "the chat log lacks the spoken line");
    const afterY = await messages(page).count();
    await page.goBack();
    await page.locator('[data-tile="z"]').waitFor({ timeout: T });
    await open("z");
    await accept("z");
    await settle();
    check((await messages(page).count()) === afterY, `the chat got a message after #z: ${await messages(page).count()} vs ${afterY}`);
    check(lines.length > 0 && chatLines().filter((l) => l.speaker === "person" && l.kind === "spoken").length === startLines + 1, "the chat log got another message after #z");
  }
} catch (e) {
  failure = e;
  if (process.env.WERK_B_DEBUG && debugPage) {
    console.error("WARNING:", await debugPage.locator('[data-slot="map-warning"]').innerText().catch(() => "?"));
    console.error("HTML:", (await debugPage.locator('aside[data-pane="right"] [data-state="turns"]').innerHTML().catch(() => "?")).slice(0, 3000));
    console.error("LOG:", existsSync(chatFile) ? readFileSync(chatFile, "utf8") : "none");
    console.error("HERO:", (await debugPage.locator("[data-hero]").first().innerText().catch(() => "?")).slice(0, 600));
    console.error("CHAT:", await debugPage.locator('aside[data-pane="right"]').innerText().catch(() => "?"));
  }
} finally {
  await browser?.close();
  await stopServer();
}
if (failure) {
  console.error((failure as Error).message ?? String(failure));
  console.error(String((failure as Error).stack ?? ""));
  process.exit(1);
}
console.log(`pass ${scenario}`);
