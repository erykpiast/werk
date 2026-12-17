// v0/29 steps: the empty, loading, removed, unknown and not-found states of the card page, in a browser on a copy of the base project.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Page } from "@playwright/test";

const root = process.env.WERK_ROOT as string;
const work = process.env.WERK_WORK as string;
const dist = process.env.WERK_DIST as string;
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
const logFile = join(work, ".werk", "log.jsonl");
const titleOfWhat = (): string => {
  const e = readFileSync(logFile, "utf8").trim().split("\n").map((l) => JSON.parse(l)).find((x) => x.type === "map:root-added" && x.id === "what");
  return e.title as string;
};

let server: ReturnType<typeof Bun.spawn> | undefined;
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
let failure: unknown;
try {
  let open = "what";
  if (scenario === "29.2") {
    card("checkout-retry", "Checkout retries");
    card("pay-retries", "Retry a payment");
  } else if (scenario === "29.3") {
    card("pay-retry", "Retry a payment");
    card("pay-retries", "Payments retry");
    ok("remove", "pay-retry");
    ok("accept", "pay-retry", "--actor", "you");
    // The removal happened on 3 Nov: the day is the one fact of the log that a test cannot wait for.
    const lines = readFileSync(logFile, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    for (const e of lines) if (e.type === "map:removed" && e.id === "pay-retry") e.at = "2026-11-03T10:00:00.000Z";
    writeFileSync(logFile, `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
  } else if (scenario === "29.4") {
    card("pay-retries", "Payments retry");
    card("pay-refund", "Refund a payment");
    card("pay-receipt", "Receipt of a payment");
    card("checkout-retry", "Checkout retries");
  } else if (scenario === "29.5") {
    card("pay-retries", "Retry a payment");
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
  server = Bun.spawn([process.execPath, `${process.env.WERK_HERE}/p29_core.ts`, work, dist], { cwd: work, stdout: "pipe", stderr: "pipe", env: process.env });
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
  const searchBox = page.getByRole("combobox", { name: "Search the map" });

  if (scenario === "29.1") {
    await page.goto(`${url}/map/what`);
    await page.getByRole("heading", { name: titleOfWhat() }).first().waitFor({ timeout: T });
    const panel = page.locator('[data-section="empty"]');
    await panel.waitFor({ timeout: T });
    check((await panel.getByRole("heading").count()) >= 1, "the panel has a heading");
    check((await panel.locator("p").count()) === 1, "the panel has one sentence");
    const button = panel.getByRole("button", { name: "Propose the first decisions under this card" });
    check((await button.count()) === 1, "the panel has the button");
    const align = await panel.evaluate((el) => getComputedStyle(el).textAlign);
    check(align === "center", `panel text is centred: ${align}`);
    const box = (await panel.boundingBox()) as { x: number; width: number };
    const host = (await panel.evaluate((el) => {
      let up = el.parentElement as HTMLElement;
      while (up.getBoundingClientRect().width === 0) up = up.parentElement as HTMLElement;
      const style = getComputedStyle(up);
      const r = up.getBoundingClientRect();
      const left = Number.parseFloat(style.paddingLeft);
      return { x: r.x + left, width: r.width - left - Number.parseFloat(style.paddingRight) };
    }));
    check(Math.abs(box.x + box.width / 2 - (host.x + host.width / 2)) < 4, `panel is centred in its column: ${JSON.stringify(box)} in ${JSON.stringify(host)}`);
    const composer = page.getByRole("textbox", { name: "Message" });
    await composer.waitFor({ timeout: T });
    check((await composer.inputValue()) === "", "the composer starts empty");
    await button.click();
    await page.waitForFunction(() => /Propose the first decisions/.test((document.querySelector('textarea, [role="textbox"]') as HTMLTextAreaElement | null)?.value ?? ""), null, { timeout: T });
    const value = await composer.inputValue();
    check(value.includes("Propose the first decisions"), `composer holds the starter message: ${value}`);
    await page.waitForTimeout(500);
    check((await page.locator('[data-role="message"]').count()) === 0, "the chat shows no sent message");
    check(await panel.isVisible(), "the panel stays on the page");
  } else if (scenario === "29.2") {
    await page.goto(`${url}/map/pay-retries`);
    await page.locator('[data-hero="pay-retries"]').waitFor({ timeout: T });
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/api/view?*", async (route) => {
      await held;
      await route.continue();
    });
    await searchBox.click();
    await searchBox.fill("Checkout");
    const result = page.locator('[data-result="checkout-retry"]');
    await result.waitFor({ timeout: T });
    const before = await page.locator('[data-hero="pay-retries"] :is(h1,h2,h3,h4)').boundingBox();
    await result.click();
    const loading = page.locator('[data-state="loading"]');
    await loading.waitFor({ timeout: T });
    check((await loading.locator('[data-tag="id"]').innerText()).trim() === "checkout-retry", "the title row shows the id");
    check((await loading.getByRole("heading").innerText()).trim() === "Checkout retries", "the title row shows the title");
    for (const part of ["why", "body", "neighbours"]) {
      const blocks = page.locator(`[data-skeleton="${part}"] [data-slot="skeleton"]`);
      check((await blocks.count()) > 0, `shimmering blocks stand in the place of the ${part}`);
      const anim = await blocks.first().evaluate((el) => getComputedStyle(el).animationName);
      check(anim !== "none", `the ${part} blocks shimmer: ${anim}`);
    }
    const shown = await page.locator("body").innerText();
    check(!shown.includes("Retry a payment"), "the old title is not shown");
    check(!shown.includes("Why text for Retry a payment") && !shown.includes("Body text for Retry a payment"), "the old text is not shown");
    check((await page.locator('[data-hero="pay-retries"]').count()) === 0, "the old card is gone");
    check(await loading.isVisible(), "the page is not blank");
    const during = await loading.getByRole("heading").boundingBox();
    release();
    await page.locator('[data-hero="checkout-retry"]').waitFor({ timeout: T });
    check((await page.locator('[data-state="loading"]').count()) === 0, "the blocks are gone");
    const text = await page.locator("body").innerText();
    check(text.includes("Why text for Checkout retries"), `the why shows: ${text}`);
    check(text.includes("Body text for Checkout retries"), "the body shows");
    const after = await page.locator('[data-hero="checkout-retry"] :is(h1,h2,h3,h4)').boundingBox();
    check(Math.abs((after?.y ?? 0) - (during?.y ?? 999)) < 2, `the title row stays where it was: ${during?.y} then ${after?.y}`);
    check(before !== null, "the first card had a title row");
  } else if (scenario === "29.3") {
    await page.goto(`${url}/map/pay-retry`);
    const missing = page.locator('[data-missing="removed"]');
    await missing.waitFor({ timeout: T });
    const heading = missing.getByRole("heading");
    check((await heading.innerText()).trim() === "Retry a payment", "the last title shows");
    const css = await heading.evaluate((el) => {
      const s = getComputedStyle(el);
      return { line: s.textDecorationLine, color: s.color, body: getComputedStyle(document.body).color };
    });
    check(css.line.includes("line-through"), `the title is struck through: ${css.line}`);
    check(css.color !== css.body, `the title is greyed: ${css.color} vs ${css.body}`);
    const text = await missing.innerText();
    check(text.includes("Removed from the map"), `removed line: ${text}`);
    check(/\b3 Nov\b/.test(text), `the date 3 Nov: ${text}`);
    check(/restore puts the card back/i.test(text), `restore hint: ${text}`);
    check(await searchBox.isVisible(), "the search box stays");
    check(await page.locator("header").first().isVisible(), "the header stays");
  } else if (scenario === "29.4") {
    await page.goto(`${url}/map/pay-retri`);
    await page.locator('[data-missing="unknown"]').waitFor({ timeout: T });
    const text = await page.locator('[data-missing="unknown"]').innerText();
    check(text.includes("No card #pay-retri"), `no-card line: ${text}`);
    const links = page.locator('[data-missing="unknown"] a');
    const n = await links.count();
    check(n >= 1 && n <= 3, `at most three links: ${n}`);
    const hrefs = await links.evaluateAll((as) => as.map((a) => a.getAttribute("href")));
    check(hrefs.some((h) => h === "/map/pay-retries"), `a link to pay-retries: ${hrefs}`);
    check(await searchBox.isVisible(), "the search box stays");
    check(await page.locator("header").first().isVisible(), "the header stays");
    await page.locator('[data-missing="unknown"] a[href="/map/pay-retries"]').click();
    await page.locator('[data-hero="pay-retries"]').waitFor({ timeout: T });
    check((await page.locator('[data-hero="pay-retries"]').innerText()).includes("Payments retry"), "the page shows the card pay-retries");
  } else if (scenario === "29.5") {
    const response = await page.goto(`${url}/map/pay-retries/extra`);
    await page.waitForTimeout(500);
    const text = await page.locator("body").innerText();
    check(/not found|no card|not exist/i.test(text), `a not-found message shows: ${text.slice(0, 400)}`);
    check((await page.locator('[data-hero="pay-retries"]').count()) === 0, "the card is not shown");
    check(!text.includes("Why text for Retry a payment") && !text.includes("Body text for Retry a payment"), "the card text is not shown");
    check(await searchBox.isVisible(), "the search box stays");
    check(await page.locator("header").first().isVisible(), "the header stays");
    check(response?.status() === 404, `status ${response?.status()}`);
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
console.log("PASS");
process.exit(0);
