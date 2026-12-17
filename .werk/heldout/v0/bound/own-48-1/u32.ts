// v0/32 steps: the composer menus and pasted images, in a browser on a copy of the base project, with the checkout's fake agent.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { delimiter, join } from "node:path";
import { chromium, type Page } from "@playwright/test";

const root = process.env.WERK_ROOT as string;
const work = process.env.WERK_WORK as string;
const dist = process.env.WERK_DIST as string;
const scratch = process.env.WERK_SCRATCH as string;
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

// The output lines of Claude Code, as the checkout's own browser tests write them.
const line = (event: Record<string, unknown>) => ({ event });
const init = (commands?: string[]) =>
  line({ type: "system", subtype: "init", session_id: "u32-session", ...(commands ? { slash_commands: commands } : {}) });
const result = line({ type: "result", subtype: "success", is_error: false, total_cost_usd: 0.1, duration_ms: 1000 });
const text = (id: string, words: string) => {
  const stream = (event: Record<string, unknown>) => line({ type: "stream_event", event });
  return [
    stream({ type: "message_start", message: { id } }),
    stream({ type: "content_block_start", index: 0, content_block: { type: "text" } }),
    stream({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: words } }),
    line({ type: "assistant", message: { id, content: [{ type: "text", text: words }] } }),
  ];
};
const script = join(scratch, "script.json");
const play = (...replies: unknown[][]) => writeFileSync(script, JSON.stringify({ roles: { chat: { replies } } }));
const launches = (): { kind: string; text?: string }[] =>
  existsSync(`${script}.launches.jsonl`)
    ? readFileSync(`${script}.launches.jsonl`, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l))
    : [];
const chatLog = () =>
  readFileSync(join(work, ".werk", "chat", "chat.jsonl"), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { speaker: string; kind: string; text: string; turn: string });

// Real PNG files of one pixel each, with their checksums.
function png(r: number, g: number, b: number): number[] {
  const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const chunk = (type: string, data: number[]) => {
    const body = [...type].map((c) => c.charCodeAt(0)).concat(data);
    return [...u32(data.length), ...body, ...u32(Bun.hash.crc32(new Uint8Array(body)) as number)];
  };
  const raw = Bun.deflateSync(new Uint8Array([0, r, g, b]));
  return [137, 80, 78, 71, 13, 10, 26, 10, ...chunk("IHDR", [...u32(1), ...u32(1), 8, 2, 0, 0, 0]), ...chunk("IDAT", [...raw]), ...chunk("IEND", [])];
}

const composer = (page: Page) => page.getByRole("textbox", { name: "Message" });
const options = (page: Page) => page.locator('[role="option"][data-option]');
const menu = (page: Page) => page.locator('[role="listbox"]');
async function paste(page: Page, name: string, type: string, bytes: number[]) {
  await composer(page).focus();
  await page.evaluate(
    ({ name, type, bytes }) => {
      const data = new DataTransfer();
      data.items.add(new File([new Uint8Array(bytes)], name, { type }));
      document.querySelector("textarea")?.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    },
    { name, type, bytes },
  );
}
const attachmentsDir = join(work, ".werk", "attachments");
const storedFiles = () => (existsSync(attachmentsDir) ? readdirSync(attachmentsDir).filter((n) => n !== ".gitignore") : []);

let server: ReturnType<typeof Bun.spawn> | undefined;
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
let failure: unknown;
try {
  if (scenario === "32.2") {
    for (const [id, title] of [
      ["ab", "The first card"],
      ["abacus-plan", "A plan for counting"],
      ["drop-report", "Drop the lab report"],
    ] as const) {
      ok("add", id, "--title", title, "--why", `Why of ${id}.`, "--parent", "what");
      ok("accept", id, "--actor", "you");
    }
  } else {
    ok("add", "checkout-retry", "--title", "Checkout retries a failed payment", "--why", "A payment that fails is tried again.", "--parent", "what");
    ok("accept", "checkout-retry", "--actor", "you");
  }
  // The command line starts a core of its own for the folder. It stops, so the core with the built client can take the map.
  const info = join(work, ".werk", "core.json");
  if (await Bun.file(info).exists()) {
    const pid = Number(/"pid":(\d+)/.exec(await Bun.file(info).text())?.[1]);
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

  play([init(["review", "refactor", "init"]), ...text("m1", "ok"), result], [...text("m2", "ok again"), result]);

  const env = {
    ...process.env,
    PATH: [`${root}/testing/fake-agent/bin`, ...(process.env.PATH ?? "").split(delimiter)].join(delimiter),
    WERK_FAKE_SCRIPT: script,
  };
  server = Bun.spawn([process.execPath, `${process.env.WERK_HERE}/u32_core.ts`, work, dist], { cwd: work, stdout: "pipe", stderr: "pipe", env });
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
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const start = scenario === "32.2" ? "what" : "checkout-retry";
  await page.goto(`${url}/map/${start}`);
  await composer(page).waitFor({ timeout: T });
  const gone = async (what: string) => {
    // A menu that must not open: give the page a moment to read its names, then look.
    await page.waitForTimeout(500);
    check((await menu(page).count()) === 0, `${what}: a menu is open`);
  };

  if (scenario === "32.1") {
    // The agent starts with a first message, so that its start event names the commands.
    await composer(page).fill("hello");
    await composer(page).press("Enter");
    await page.locator("[data-turn-end]").first().waitFor({ timeout: T });

    await composer(page).fill("");
    await composer(page).pressSequentially("look at this /re");
    await options(page).first().waitFor({ timeout: T });
    const names = await options(page).evaluateAll((els) => els.map((e) => e.getAttribute("data-option")));
    check(names.includes("review") && names.includes("refactor"), `menu lists review and refactor: ${JSON.stringify(names)}`);
    check(!names.includes("init"), `menu lists init: ${JSON.stringify(names)}`);
    const box = await menu(page).boundingBox();
    const cbox = await composer(page).boundingBox();
    check(box && cbox && box.y + box.height <= cbox.y + 1, "the menu is not above the composer");

    await composer(page).press("Escape");
    check((await menu(page).count()) === 0, "Escape does not close the menu");
    check((await composer(page).inputValue()) === "look at this /re", `text after Escape: ${await composer(page).inputValue()}`);

    await composer(page).fill("");
    await composer(page).pressSequentially("open src/a");
    await gone("open src/a");
    await composer(page).fill("");
    await composer(page).pressSequentially("see /src/app");
    await gone("see /src/app");

    await composer(page).fill("");
    await composer(page).pressSequentially("/re");
    await options(page).first().waitFor({ timeout: T });
    await composer(page).press("ArrowDown");
    await composer(page).press("Enter");
    check((await composer(page).inputValue()) === "/refactor ", `text after choice: ${JSON.stringify(await composer(page).inputValue())}`);
    const caret = await composer(page).evaluate((el) => (el as HTMLTextAreaElement).selectionStart === (el as HTMLTextAreaElement).value.length && (el as HTMLTextAreaElement).selectionEnd === (el as HTMLTextAreaElement).value.length);
    check(caret, "the caret is not after the space");
  } else if (scenario === "32.2") {
    await composer(page).pressSequentially("compare with #ab");
    await options(page).nth(2).waitFor({ timeout: T });
    const names = await options(page).evaluateAll((els) => els.map((e) => e.getAttribute("data-option")));
    check(JSON.stringify(names) === JSON.stringify(["ab", "abacus-plan", "drop-report"]), `menu order: ${JSON.stringify(names)}`);
    await composer(page).press("Tab");
    check((await composer(page).inputValue()) === "compare with #ab ", `text after Tab: ${JSON.stringify(await composer(page).inputValue())}`);
    await composer(page).fill("");
    await composer(page).pressSequentially("#");
    await gone("a bare hash");
    await composer(page).fill("");
    await composer(page).pressSequentially("`#ab");
    await gone("backtick hash");
  } else if (scenario === "32.3") {
    await page.evaluate(() => {
      const w = window as unknown as { __spin: boolean };
      w.__spin = false;
      new MutationObserver(() => {
        if (document.querySelector("[data-spinner]")) w.__spin = true;
      }).observe(document.body, { subtree: true, childList: true, attributes: true });
    });
    await paste(page, "one.png", "image/png", png(255, 0, 0));
    check((await composer(page).inputValue()) === "[Image #1]", `composer after first paste: ${JSON.stringify(await composer(page).inputValue())}`);
    await page.locator('[data-chip="stored"]').waitFor({ timeout: T });
    check(await page.evaluate(() => (window as unknown as { __spin: boolean }).__spin), "no spinner chip was ever shown");
    check((await page.locator("[data-chip] [data-reason]").count()) === 0, "a chip shows a refusal");
    const chips = page.locator("[data-chip]");
    const firstSrc = await chips.nth(0).locator("img").getAttribute("src");

    await paste(page, "two.png", "image/png", png(0, 0, 255));
    check((await composer(page).inputValue()) === "[Image #1][Image #2]", `composer after second paste: ${JSON.stringify(await composer(page).inputValue())}`);
    await page.locator('[data-chip="stored"]').nth(1).waitFor({ timeout: T });
    check((await chips.count()) === 2, "a second chip does not show");
    const secondSrc = await chips.nth(1).locator("img").getAttribute("src");
    check(firstSrc && secondSrc && firstSrc !== secondSrc, "the two images have one stored name");

    await page.getByRole("button", { name: "Remove image 1" }).click();
    const v = await composer(page).inputValue();
    check(!v.includes("[Image #2]") && v === "[Image #1]", `text after the removal: ${JSON.stringify(v)}`);
    check((await chips.count()) === 1, "the removed chip stays");
    check((await chips.nth(0).innerText()).includes("[Image #1]"), `the chip is not renumbered: ${await chips.nth(0).innerText()}`);
    check((await chips.nth(0).locator("img").getAttribute("src")) === secondSrc, "the remaining chip is not the second image");

    await composer(page).focus();
    await composer(page).press("End");
    await composer(page).pressSequentially(" what is wrong here?");
    await composer(page).press("Enter");
    await page.locator('[data-image="[Image #1]"] img').waitFor({ timeout: T });
    await page.locator("[data-turn-end]").first().waitFor({ timeout: T });
    const shown = await page.locator('[data-image="[Image #1]"] img').getAttribute("src");
    check(shown === secondSrc, `the sent message shows another image: ${shown}`);

    const stored = storedFiles().filter((n) => n.endsWith(".png"));
    const sent = launches().find((r) => r.kind === "message")?.text ?? "";
    const m = /^\[Image #1\] is the image at (.+)$/m.exec(sent);
    check(m, `no line maps [Image #1] to a path in the turn: ${JSON.stringify(sent)}`);
    const path = (m?.[1] ?? "").trim();
    check(path.startsWith(`${attachmentsDir}/`) && !path.slice(attachmentsDir.length + 1).includes("/"), `path outside the attachments folder: ${path}`);
    check(existsSync(path), `no file at ${path}`);
    check(stored.includes(path.slice(attachmentsDir.length + 1)), "the path names no stored image");
    check(/^Open each image/m.test(sent.slice(sent.indexOf(path))) || /open/i.test(sent.slice(sent.indexOf(path) + path.length)), `the line does not ask to open the image: ${JSON.stringify(sent)}`);
    const tooling = chatLog().find((l) => l.kind === "tooling" && l.text.includes("is the image at"));
    check(tooling?.text.startsWith("[Image #1] is the image at "), `the turn's image line does not start with the mapping: ${JSON.stringify(tooling)}`);
  } else if (scenario === "32.4") {
    await paste(page, "notes.png", "image/png", [...new TextEncoder().encode("this is only text")]);
    const chip = page.locator('[data-chip="refused"]');
    await chip.waitFor({ timeout: T });
    check((await chip.innerText()).includes("not a PNG, JPEG, GIF or WebP image"), `chip reason: ${await chip.innerText()}`);
    await composer(page).fill("see this");
    await composer(page).press("Enter");
    await page.locator("[data-turn-end]").first().waitFor({ timeout: T });
    const sent = launches().find((r) => r.kind === "message")?.text ?? "";
    check(sent.endsWith("see this"), `the turn does not carry the text: ${JSON.stringify(sent)}`);
    check(!sent.includes("is the image at"), `a line maps the refused image: ${JSON.stringify(sent)}`);
    check(chatLog().some((l) => l.speaker === "person" && l.kind === "spoken" && l.text === "see this"), "the spoken message is not 'see this'");
    check(!readFileSync(join(work, ".werk", "chat", "chat.jsonl"), "utf8").includes("is the image at"), "the log holds an image line");
    check(storedFiles().length === 0, `files stored: ${JSON.stringify(storedFiles())}`);
  } else if (scenario === "32.5") {
    await paste(page, "shot.png", "image/png", png(0, 255, 0));
    const chipImg = page.locator('[data-chip="stored"] img');
    await chipImg.waitFor({ timeout: T });
    const src = (await chipImg.getAttribute("src")) as string;
    const name = decodeURIComponent(src.slice(src.lastIndexOf("/") + 1));
    check(storedFiles().includes(name), `the server did not store ${name}`);

    const good = await page.goto(`${url}${src}`);
    check(good?.status() === 200 && (good.headers()["content-type"] ?? "").startsWith("image/png"), `stored image: ${good?.status()} ${good?.headers()["content-type"]}`);
    check((await page.locator("img").count()) === 1 && (await page.locator("img").evaluate((i: HTMLImageElement) => i.naturalWidth)) > 0, "the browser shows no image");

    const marker = "map:root-added";
    check(readFileSync(join(work, ".werk", "log.jsonl"), "utf8").includes(marker), "setup: the log has no marker");
    const dir = src.slice(0, src.lastIndexOf("/"));
    const bad = [
      `${dir}/..%2F${name}`,
      `${dir}/..%2Flog.jsonl`,
      `${dir}/..%2Fboard.jsonl`,
      `${dir}/x/${name}`,
      `${dir}/%2E%2E/log.jsonl`,
      `${dir}/${name}/..%2Flog.jsonl`,
      `${dir}/neverstored-abcdef012345.png`,
      `${dir}/${name.replace(/\.png$/, ".txt")}`,
    ];
    for (const path of bad) {
      const res = await page.goto(`${url}${path}`);
      const body = await page.locator("body").innerText();
      check(res?.status() === 404, `${path}: status ${res?.status()}`);
      check(/not found/i.test(body), `${path}: no not-found message: ${body.slice(0, 80)}`);
      check(!body.includes(marker), `${path}: the log is shown`);
    }
    // The browser tidies a dot segment before it sends. A raw request sends it as it is.
    const port = Number(new URL(url).port);
    for (const target of [`${dir}/../log.jsonl`, `${dir}/../${name}`, `${dir}/.././attachments/../log.jsonl`]) {
      const answer = await new Promise<string>((resolve, reject) => {
        let got = "";
        const s = connect(port, "127.0.0.1", () => s.write(`GET ${target} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nConnection: close\r\n\r\n`));
        s.on("data", (d) => {
          got += d.toString("latin1");
        });
        s.on("end", () => resolve(got));
        s.on("error", reject);
      });
      check(!answer.includes(marker), `${target}: the raw answer shows the log`);
      check(/^HTTP\/1\.1 404/.test(answer), `${target}: raw answer ${answer.slice(0, 40)}`);
    }
  } else throw new Error(`unknown scenario ${scenario}`);
} catch (e) {
  failure = e;
}
try {
  await browser?.close();
} catch {}
try {
  server?.kill("SIGTERM");
  await Promise.race([server?.exited, Bun.sleep(5000)]);
  server?.kill("SIGKILL");
} catch {}
if (failure) {
  console.log(String((failure as Error).stack ?? failure));
  process.exit(1);
}
console.log(`ok ${scenario}`);
process.exit(0);
