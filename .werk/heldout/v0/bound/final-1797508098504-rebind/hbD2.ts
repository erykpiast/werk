// v0/32 and v0/33 steps: the chat composer and the Next-line buttons, in a browser on a copy of the base project.
// A real server (this checkout's core with a client build), the fake agent first on the program search list, Playwright.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { chromium, type Page } from "@playwright/test";

const root = process.env.WERK_ROOT as string;
const work = process.env.WERK_WORK as string;
const dist = process.env.WERK_DIST as string;
const here = process.env.WERK_HERE as string;
const scenario = process.argv[2] as string;
const cli = `${root}/core/program/src/cli.ts`;
const T = 10000;
const check = (cond: unknown, msg: string): void => {
  if (!cond) throw new Error(`FAIL: ${msg}`);
};
const ok = (...args: string[]): void => {
  const r = Bun.spawnSync([process.execPath, cli, ...args], { cwd: work, env: process.env });
  if (r.exitCode !== 0) throw new Error(`FAIL: werk ${args.join(" ")} exit ${r.exitCode}: ${r.stdout}${r.stderr}`);
};
const card = (id: string, title: string, parent = "what") => {
  ok("add", id, "--title", title, "--why", `Why text for ${title}.`, "--body", `Body text for ${title}.`, "--parent", parent);
  ok("accept", id, "--actor", "you");
};

// The scripted agent: output lines of Claude Code, as the repository's own browser tests write them.
type Step = Record<string, unknown>;
const line = (event: Record<string, unknown>): Step => ({ event });
const stream = (event: Record<string, unknown>): Step => line({ type: "stream_event", event });
const initWith = (commands: string[]): Step => line({ type: "system", subtype: "init", session_id: "d2-session", slash_commands: commands });
const result = (): Step => line({ type: "result", subtype: "success", is_error: false, total_cost_usd: 0.1, duration_ms: 1000 });
const text = (id: string, words: string): Step[] => {
  const half = Math.ceil(words.length / 2);
  return [
    stream({ type: "message_start", message: { id } }),
    stream({ type: "content_block_start", index: 0, content_block: { type: "text" } }),
    stream({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: words.slice(0, half) } }),
    stream({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: words.slice(half) } }),
    line({ type: "assistant", message: { id, content: [{ type: "text", text: words }] } }),
  ];
};
const reply = (id: string, words: string, commands: string[] = []): Step[] => [initWith(commands), ...text(id, words), result()];

const scratch = realpathSync(mkdtempSync(join(tmpdir(), "hbd2-")));
const scriptPath = join(scratch, "script.json");
const play = (...replies: Step[][]) => writeFileSync(scriptPath, JSON.stringify({ roles: { chat: { replies } } }));
const records = (): { kind: string; text?: string }[] => {
  const p = `${scriptPath}.launches.jsonl`;
  return existsSync(p) ? readFileSync(p, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
};
const messages = () => records().filter((r) => r.kind === "message").map((r) => r.text ?? "");

// A real PNG: signature, header, one data chunk and the end chunk, each with its checksum.
const png = (w: number, h: number, rgb: [number, number, number]): Uint8Array => {
  const chunk = (type: string, data: Uint8Array) => {
    const body = new Uint8Array(4 + data.length);
    body.set(new TextEncoder().encode(type), 0);
    body.set(data, 4);
    const out = new Uint8Array(12 + data.length);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, data.length);
    out.set(body, 4);
    dv.setUint32(8 + data.length, Bun.hash.crc32(body) >>> 0);
    return out;
  };
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, w);
  dv.setUint32(4, h);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const raw = new Uint8Array(h * (1 + w * 3));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(rgb, y * (1 + w * 3) + 1 + x * 3);
  const parts = [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", Bun.deflateSync(raw)), chunk("IEND", new Uint8Array(0))];
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  return all;
};
const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");

let server: ReturnType<typeof Bun.spawn> | undefined;
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
let failure: unknown;
try {
  // The cards of each scenario are written before the server starts.
  if (scenario === "32.2") {
    card("ab", "The two letters");
    card("abacus-plan", "Count with beads");
    card("drop-report", "Drop the lab report");
  } else if (scenario.startsWith("32.") || scenario === "33.2") {
    card("checkout-retry", "Checkout retries");
  }
  if (scenario === "33.2") card("other", "Another card");

  if (scenario === "32.1") play(reply("m1", "hi", ["review", "refactor", "init"]));
  else if (scenario === "33.1") play(reply("m1", 'Done.\nNext: reply "go, 1" or "go, 2".'));
  else if (scenario === "33.2") play(reply("m1", "Pick one.\nNext: pick 1, 2 or 3."), reply("m2", "got it"), reply("m3", "thanks too"));
  else if (scenario === "33.3")
    play(reply("m1", 'First.\nNext: click ✓ on the card, or say "next".'), reply("m2", 'Second.\nNext: the title should say "paused".'));
  else play(reply("m1", "seen"), reply("m2", "seen again"));

  // The command line starts a core of its own for the folder. It stops, so the core with the built client can take the map.
  const info = join(work, ".werk", "core.json");
  if (existsSync(info)) {
    const pid = Number(/"pid":(\d+)/.exec(readFileSync(info, "utf8"))?.[1]);
    if (pid) {
      try {
        process.kill(pid, "SIGTERM");
      } catch {}
      for (let i = 0; i < 100; i++) {
        try {
          process.kill(pid, 0);
        } catch {
          break;
        }
        await Bun.sleep(100);
      }
    }
  }
  const fakeBin = `${root}/testing/fake-agent/bin`;
  server = Bun.spawn([process.execPath, `${here}/hb_core.ts`, work, dist], {
    cwd: work,
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env, PATH: [fakeBin, ...(process.env.PATH ?? "").split(delimiter)].join(delimiter), WERK_FAKE_SCRIPT: scriptPath },
  });
  let seen = "";
  const url = await new Promise<string>((resolve, reject) => {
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
    void pump(server?.stdout as ReadableStream<Uint8Array>);
    void pump(server?.stderr as ReadableStream<Uint8Array>);
  });

  browser = await chromium.launch();
  const page: Page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  const composer = page.getByRole("textbox", { name: "Message" });
  const menu = page.getByRole("listbox");
  const options = page.getByRole("option");
  const optionIds = async () => page.locator("[role=option][data-option]").evaluateAll((els) => els.map((e) => e.getAttribute("data-option")));
  const turnEnds = (n: number) => page.waitForFunction((k) => document.querySelectorAll("[data-turn-end]").length >= k, n, { timeout: T });
  const send = async (words: string) => {
    await composer.fill(words);
    await composer.press("Enter");
  };
  const paste = async (name: string, type: string, base64: string) => {
    await composer.focus();
    await page.evaluate(
      ({ name, type, base64 }) => {
        const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
        const data = new DataTransfer();
        data.items.add(new File([bytes], name, { type }));
        document.querySelector("textarea")?.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
      },
      { name, type, base64 },
    );
  };
  const open = async (id: string) => {
    await page.goto(`${url}/map/${id}`);
    await composer.waitFor({ timeout: T });
  };

  if (scenario === "32.1") {
    await open("checkout-retry");
    // The agent names its commands in the start event of its first launch, so one message starts it.
    await send("hello");
    await turnEnds(1);
    await composer.fill("look at this /re");
    await menu.waitFor({ timeout: T });
    const names = (await options.allTextContents()).map((t) => t.trim());
    check(names.some((n) => n.includes("review")) && names.some((n) => n.includes("refactor")), `menu lists review and refactor: ${names}`);
    check(!names.some((n) => n.includes("init")), `menu does not list init: ${names}`);
    await composer.press("Escape");
    check((await menu.count()) === 0, "Escape closes the menu");
    check((await composer.inputValue()) === "look at this /re", `text stays: ${await composer.inputValue()}`);
    for (const words of ["open src/a", "see /src/app"]) {
      await composer.fill("");
      await composer.fill(words);
      await page.waitForTimeout(300);
      check((await menu.count()) === 0, `no menu for "${words}"`);
    }
    await composer.fill("");
    await composer.fill("/re");
    await menu.waitFor({ timeout: T });
    await composer.press("ArrowDown");
    await composer.press("Enter");
    const value = await composer.inputValue();
    check(value === "/refactor ", `composer text is "/refactor " got ${JSON.stringify(value)}`);
    const caret = await composer.evaluate((el) => (el as HTMLTextAreaElement).selectionStart);
    check(caret === value.length, `caret after the space: ${caret}`);
  } else if (scenario === "32.2") {
    await open("checkout-retry");
    await composer.fill("compare with #ab");
    await menu.waitFor({ timeout: T });
    const ids = (await optionIds()) as string[];
    const at = (id: string) => ids.indexOf(id);
    check(at("ab") === 0, `ab is first: ${ids}`);
    check(at("abacus-plan") > at("ab"), `abacus-plan after ab: ${ids}`);
    check(at("drop-report") > at("abacus-plan"), `the title match comes after the id matches: ${ids}`);
    await composer.press("Tab");
    check((await composer.inputValue()) === "compare with #ab ", `Tab fills: ${JSON.stringify(await composer.inputValue())}`);
    await composer.fill("");
    await composer.fill("#");
    await page.waitForTimeout(300);
    check((await menu.count()) === 0, "a bare hash opens no menu");
    await composer.fill("");
    await composer.fill("`#ab");
    await page.waitForTimeout(300);
    check((await menu.count()) === 0, "a hash after a backtick opens no menu");
  } else if (scenario === "32.3") {
    await open("checkout-retry");
    // The upload is held for a moment, so that the chip with the spinner can be seen.
    await page.route("**/api/attachments", async (route) => {
      await new Promise((r) => setTimeout(r, 800));
      await route.continue();
    });
    await composer.focus();
    await paste("one.png", "image/png", b64(png(8, 8, [200, 30, 30])));
    check((await composer.inputValue()).includes("[Image #1]"), `token in the text: ${await composer.inputValue()}`);
    const chips = page.locator("[data-slot=image-chips] li");
    check((await chips.count()) === 1, "a chip shows");
    check((await page.getByRole("img", { name: "uploading" }).count()) === 1, "the chip shows a spinner");
    await page.locator("[data-chip=stored]").waitFor({ timeout: T });
    check((await page.locator("[data-chip=refused]").count()) === 0, "no refusal on the chip");
    check((await page.getByRole("img", { name: "uploading" }).count()) === 0, "the spinner ended");
    await paste("two.png", "image/png", b64(png(9, 9, [30, 30, 200])));
    check((await composer.inputValue()).includes("[Image #2]"), `second token: ${await composer.inputValue()}`);
    await page.locator("[data-chip=stored]").nth(1).waitFor({ timeout: T });
    check((await chips.count()) === 2, "second chip shows");
    await page.getByRole("button", { name: "Remove image 1" }).click();
    const afterRemove = await composer.inputValue();
    check((await chips.count()) === 1, "one chip remains");
    check(afterRemove.split("[Image #1]").length === 2 && !afterRemove.includes("[Image #2]"), `text renumbered: ${JSON.stringify(afterRemove)}`);
    check(((await chips.first().textContent()) ?? "").includes("[Image #1]"), "the remaining chip is renumbered");
    await composer.press("End");
    await page.keyboard.type(" what is wrong here?");
    await composer.press("Enter");
    await page.locator('[data-image="[Image #1]"] img').waitFor({ timeout: T });
    await turnEnds(1);
    const sent = messages();
    check(sent.length === 1, `the agent got one message: ${sent.length}`);
    const m = /\[Image #1\] is the image at (\S+)/.exec(sent[0] as string);
    check(m, `the turn maps [Image #1] to a path: ${sent[0]}`);
    const path = m?.[1] as string;
    const folder = realpathSync(join(work, ".werk", "attachments"));
    check(path.startsWith(`${folder}/`) || path.startsWith(`${join(work, ".werk", "attachments")}/`), `path inside the attachments folder: ${path}`);
    check(existsSync(path), "the stored file exists");
    check(/open each image/i.test(sent[0] as string), `the line asks to open the image: ${sent[0]}`);
  } else if (scenario === "32.4") {
    await open("checkout-retry");
    await paste("notes.png", "image/png", btoa("this is only text"));
    const chip = page.locator("[data-slot=image-chips] li");
    await chip.waitFor({ timeout: T });
    await page.locator("[data-chip=refused]").waitFor({ timeout: T });
    const chipText = (await chip.textContent()) ?? "";
    check(chipText.includes("not a PNG, JPEG, GIF or WebP image"), `chip reason: ${chipText}`);
    await composer.fill("see this");
    await composer.press("Enter");
    await turnEnds(1);
    const sent = messages();
    // The first turn of a new agent starts with the block of the open card, then the person's words.
    check(sent.length === 1 && (sent[0] as string).trimEnd().endsWith("see this"), `turn holds the text: ${JSON.stringify(sent)}`);
    check(!(sent[0] as string).includes("is the image at"), "no line maps the refused image");
    const dir = join(work, ".werk", "attachments");
    const files = existsSync(dir) ? readdirSync(dir).filter((f) => f !== ".gitignore") : [];
    check(files.length === 0, `no stored file: ${files}`);
  } else if (scenario === "32.5") {
    await open("checkout-retry");
    await paste("one.png", "image/png", b64(png(8, 8, [10, 200, 10])));
    await page.locator("[data-chip=stored]").waitFor({ timeout: T });
    const name = await page.locator("[data-chip=stored] img").evaluate((el) => decodeURIComponent((el as HTMLImageElement).src.split("/").pop() as string));
    check(/\.png$/.test(name), `a stored name: ${name}`);
    const shown = await page.goto(`${url}/api/attachments/${encodeURIComponent(name)}`);
    check(shown?.status() === 200, `the stored image opens: ${shown?.status()}`);
    check((shown?.headers()["content-type"] ?? "").startsWith("image/png"), `content type: ${shown?.headers()["content-type"]}`);
    const logText = readFileSync(join(work, ".werk", "log.jsonl"), "utf8");
    const notFound = async (path: string) => {
      const r = await fetch(`${url}${path}`);
      const body = await r.text();
      check(r.status === 404, `${path} answers not found, got ${r.status}`);
      check(/not found/i.test(body), `${path} says not found: ${body.slice(0, 80)}`);
      check(!body.includes("map:root-added") && body !== logText, `${path} does not show the log`);
    };
    // fetch keeps the encoded dots, so the path part reaches the server as typed.
    await notFound("/api/attachments/..%2Flog.jsonl");
    await notFound("/api/attachments/%2e%2e/log.jsonl");
    await notFound(`/api/attachments/extra/${encodeURIComponent(name)}`);
    await notFound(`/api/attachments/..%2Fattachments%2F${encodeURIComponent(name)}`);
    await notFound("/api/attachments/never-stored-abcdef123456.png");
    // The browser shows the same words.
    await page.goto(`${url}/api/attachments/never-stored-abcdef123456.png`);
    check(/not found/i.test(await page.locator("body").innerText()), "the browser shows a not-found message");
  } else if (scenario === "33.1") {
    await open("checkout-retry");
    await send("start");
    await turnEnds(1);
    const turn = page.locator("[data-turn]").last();
    const names = await turn.getByRole("button").allTextContents();
    check(JSON.stringify(names.map((n) => n.trim())) === JSON.stringify(["go, 1", "go, 2"]), `two buttons in order: ${JSON.stringify(names)}`);
  } else if (scenario === "33.2") {
    await open("checkout-retry");
    await send("start");
    await turnEnds(1);
    const turn1 = page.locator("[data-turn]").first();
    const labels = (await turn1.getByRole("button").allTextContents()).map((n) => n.trim());
    check(JSON.stringify(labels) === JSON.stringify(["1", "2", "3"]), `buttons 1 2 3: ${JSON.stringify(labels)}`);
    await composer.fill("check the title");
    await turn1.getByRole("button", { name: "2", exact: true }).click();
    await page.locator("[data-turn]").nth(1).waitFor({ timeout: T });
    const second = page.locator("[data-turn]").nth(1).locator('[data-role="message"]');
    check(((await second.textContent()) ?? "").trim() === "2", `the log shows a message "2": ${await second.textContent()}`);
    check((await composer.inputValue()) === "check the title", `draft stays: ${await composer.inputValue()}`);
    await turnEnds(2);
    // The log line of the message names the way it was sent and the open card.
    const log = readFileSync(join(work, ".werk", "chat", "chat.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    const line2 = log.find((l) => l.kind === "spoken" && l.text === "2");
    check(line2, `a log line holds the message 2: ${JSON.stringify(log)}`);
    const same = log.filter((l) => l.turn === line2.turn);
    check(same.some((l) => l.kind === "tooling" && /sent by a next button/.test(l.text)), `the turn is marked as sent by a button: ${JSON.stringify(same)}`);
    check(same.some((l) => l.kind === "tooling" && l.text.includes("checkout-retry")), `the turn has the open card: ${JSON.stringify(same)}`);
    await send("thanks");
    await page.waitForFunction(() => document.querySelectorAll("[data-turn]").length >= 3, null, { timeout: T });
    check((await page.locator("[data-turn]").first().getByRole("button").count()) === 0, "the buttons are gone");
  } else if (scenario === "33.3") {
    await open("checkout-retry");
    await send("first");
    await turnEnds(1);
    const turn1 = page.locator("[data-turn]").first();
    const labels = (await turn1.getByRole("button").allTextContents()).map((n) => n.trim());
    check(JSON.stringify(labels) === JSON.stringify(["next"]), `exactly one button, "next": ${JSON.stringify(labels)}`);
    check((await turn1.getByRole("button", { name: "✓" }).count()) === 0, "no button for ✓");
    await send("second");
    await turnEnds(2);
    const turn2 = page.locator("[data-turn]").nth(1);
    check((await turn2.getByRole("button").count()) === 0, "the second message shows no button");
    check(((await turn2.textContent()) ?? "").includes("paused"), "the second reply is on the page");
  } else throw new Error(`unknown scenario ${scenario}`);
  console.log(`PASS ${scenario}`);
} catch (error) {
  failure = error;
} finally {
  await browser?.close();
  server?.kill("SIGTERM");
  await server?.exited;
}
if (failure) {
  console.error(failure instanceof Error ? failure.message : failure);
  process.exit(1);
}
process.exit(0);
