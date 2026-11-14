// v0/09 steps: how card text and chat text render in the browser.
import { join } from "node:path";
import { chromium, type Page } from "@playwright/test";
import { check, fakeEnv, run, scratch, startServer, werkRun, work, writeScript, until, type Server } from "./b_common";

const scenario = process.argv[2] as string;
const dir = scratch("werk-b09-");
const script = join(dir, "script.json");
const ok = (...args: string[]): string => {
  const r = werkRun(undefined, work, ...args);
  if (r.code !== 0) throw new Error(`FAIL: werk ${args.join(" ")} exit ${r.code}: ${r.out}${r.err}`);
  return r.out;
};
const card = (id: string, title: string, body = "", accept = true) => {
  ok("add", id, "--title", title, "--why", `Why of ${id}.`, "--parent", "what", ...(body === "" ? [] : ["--body", body]));
  if (accept) ok("accept", id, "--actor", "you");
};
let server: Server | undefined;
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
const bodyOf = async (page: Page, id: string) => {
  await page.goto(`${server?.base}/v/map/${id}`);
  const body = page.locator(`[data-view="card"][data-card="${id}"] [data-part="body"]`);
  await body.waitFor({ timeout: 15000 });
  return body;
};
/** Sends one message in the chat pane and returns the first reply element once it shows. */
async function chatReply(text: string, md: string) {
  writeScript(script, { chat: { replies: [[{ event: { type: "assistant", session_id: "s9", message: { id: "m1", content: [{ type: "text", text: md }] } } }, { event: { type: "result", session_id: "s9", is_error: false, duration_ms: 1000, total_cost_usd: 0.01 } }]] } });
  server = await startServer(fakeEnv(script));
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  await page.goto(`${server.base}/v/map/what`);
  const composer = page.getByRole("textbox", { name: "Message" });
  await composer.waitFor();
  await composer.fill(text);
  await composer.press("Enter");
  const reply = page.locator('[data-part="reply"]').first();
  await reply.waitFor({ timeout: 15000 });
  return { page, reply };
}
const LONG = "x".repeat(400);

await run(async () => {
  if (scenario === "09.1") {
    const body = [
      "A [dangerous link](javascript:alert(1)) in text.",
      "",
      "```TypeScript",
      `const label: string = "${LONG}";`,
      "```",
      "",
      "```zzzlang",
      `unknown grammar line ${LONG}`,
      "second line",
      "```",
    ].join("\n");
    card("risky", "Risky card", body);
    server = await startServer(fakeEnv(script));
    browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
    const el = await bodyOf(page, "risky");
    check((await el.locator("a").count()) === 0, `an anchor exists in the body: ${await el.innerHTML()}`);
    const text = await el.locator("p").first().innerText();
    check(text.includes("[dangerous link](javascript:alert(1))"), `link as written: ${text}`);
    const boxes = el.locator(".code-box");
    check((await boxes.count()) === 2, `boxes: ${await boxes.count()}`);
    const ts = boxes.nth(0);
    check((await ts.locator(".code-tag").innerText()) === "TypeScript", `ts corner label: ${await ts.innerHTML()}`);
    check((await ts.locator('pre code [class^="tok-"]').count()) > 0, "no syntax colour in the TypeScript box");
    const un = boxes.nth(1);
    check((await un.locator(".code-tag").innerText()) === "zzzlang", `unknown corner label: ${await un.innerHTML()}`);
    check((await un.locator('pre code [class^="tok-"]').count()) === 0, "colour in the unknown box");
    const code = await un.locator("pre code").innerText();
    check(code === `unknown grammar line ${LONG}\nsecond line`, `unknown code text: ${code.slice(0, 80)}`);
    for (const [name, box] of [["TypeScript", ts], ["unknown", un]] as const) {
      const pre = box.locator("pre");
      const ox = await pre.evaluate((e) => getComputedStyle(e).overflowX);
      check(ox === "auto" || ox === "scroll", `${name} overflow-x ${ox}`);
      const moved = await pre.evaluate((e) => { e.scrollLeft = 80; return [e.scrollWidth > e.clientWidth, e.scrollLeft]; });
      check(moved[0] === true && (moved[1] as number) > 0, `${name} box does not scroll sideways: ${moved}`);
    }
    const colours = await ts.locator('pre code [class^="tok-"]').evaluateAll((els) => els.map((e) => getComputedStyle(e).color));
    const base = await ts.locator("pre code").evaluate((e) => getComputedStyle(e).color);
    check(colours.some((c) => c !== base), `token colours equal the plain colour: ${colours} vs ${base}`);
  } else if (scenario === "09.2") {
    const md = [
      "Links: [web](https://example.com/a), [mail](mailto:me@example.com), [path](/v/map/what), [page](#section).",
      "",
      "```ts",
      "const a: number = 1;",
      "```",
      "",
      "```",
      "  indented",
      "    more",
      "```",
    ].join("\n");
    const { reply } = await chatReply("show me", md);
    const links = await reply.locator("a").evaluateAll((els) => els.map((e) => [e.getAttribute("href"), e.textContent]));
    const want = ["https://example.com/a", "mailto:me@example.com", "/v/map/what", "#section"];
    check(JSON.stringify(links.map((l) => l[0])) === JSON.stringify(want), `links: ${JSON.stringify(links)}`);
    for (const a of await reply.locator("a").all()) check(await a.isVisible(), "a link is not visible");
    const boxes = reply.locator(".code-box");
    check((await boxes.count()) === 2, `boxes: ${await boxes.count()}`);
    check((await boxes.nth(0).locator(".code-tag").innerText()) === "ts", "ts label");
    check((await boxes.nth(0).locator('pre code [class^="tok-"]').count()) > 0, "no colour in the ts box");
    check((await boxes.nth(1).locator('[class^="tok-"]').count()) === 0, "colour in the untagged box");
    check((await boxes.nth(1).locator(".code-tag").count()) === 0, "a label on the untagged box");
    const code = await boxes.nth(1).locator("pre code").evaluate((e) => e.textContent);
    check(code === "  indented\n    more", `untagged code: ${JSON.stringify(code)}`);
    const colours = await boxes.nth(0).locator('pre code [class^="tok-"]').evaluateAll((els) => els.map((e) => getComputedStyle(e).color));
    const base = await boxes.nth(0).locator("pre code").evaluate((e) => getComputedStyle(e).color);
    check(colours.some((c) => c !== base), `token colours equal the plain colour: ${colours} vs ${base}`);
  } else if (scenario === "09.3") {
    card("first", "First list", "1. a\n\n2. b");
    card("second", "Second list", "3. c\n\n   inner paragraph\n\n4. d\n\nAfter the list.");
    server = await startServer(fakeEnv(script));
    browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
    const b1 = await bodyOf(page, "first");
    check((await b1.locator("ol").count()) === 1, `lists in the first text: ${await b1.innerHTML()}`);
    const items1 = await b1.locator("ol > li").allInnerTexts();
    check(items1.length === 2 && items1[0]?.trim() === "a" && items1[1]?.trim() === "b", `first items: ${JSON.stringify(items1)}`);
    const start1 = Number((await b1.locator("ol").getAttribute("start")) ?? "1");
    check(start1 === 1, `the first list starts at ${start1}`);
    const b2 = await bodyOf(page, "second");
    check((await b2.locator("ol").count()) === 1, `lists in the second text: ${await b2.innerHTML()}`);
    check((await b2.locator("ol").getAttribute("start")) === "3", "the list does not start at 3");
    check((await b2.locator("ol > li").nth(0).locator("p").filter({ hasText: "inner paragraph" }).count()) === 1, "the indented paragraph is not inside the first item");
    const after = b2.locator("p", { hasText: "After the list." });
    check((await after.count()) === 1, "the sentence is missing");
    check((await after.evaluate((e) => e.closest("li") === null && e.parentElement?.tagName !== "OL")) === true, "the sentence is inside the list");
    check((await b2.locator("ol > li").count()) === 2, "the sentence became an item");
    const [ob, ab] = [await b2.locator("ol").boundingBox(), await after.boundingBox()];
    check(ob && ab && ab.y >= ob.y + ob.height - 1, "the sentence is not below the list");
  } else if (scenario === "09.4") {
    card("new-idea", "A new idea", "", false);
    const md = [
      "Open #what. Then see what and #new-idea and #missing-card.",
      "",
      "Spans: `what-now` and `git status`.",
      "",
      "```",
      "#what",
      "```",
    ].join("\n");
    const { reply } = await chatReply("refs", md);
    const p = reply.locator("p").first();
    const links = await reply.locator("a").evaluateAll((els) => els.map((e) => ({ text: e.textContent, mono: !!e.querySelector("code") || e.tagName === "CODE", href: e.getAttribute("href") })));
    const what = links.find((l) => l.text === "#what");
    check(what !== undefined && what.mono, `#what is not a monospace link: ${JSON.stringify(links)} html: ${await reply.innerHTML()}`);
    check(/\/what$/.test(what?.href ?? ""), `#what href: ${what?.href}`);
    const ptext = await p.innerText();
    check(ptext.includes("#what. Then see what and"), `the full stop or the plain 'see what': ${ptext}`);
    check(!links.some((l) => l.text === "what"), "'see what' became a link");
    check(links.some((l) => l.text === "#new-idea"), `#new-idea is not a link: ${JSON.stringify(links)}`);
    check(!links.some((l) => l.text === "#missing-card"), "#missing-card became a link");
    check(ptext.includes("#missing-card"), "#missing-card text is missing");
    const code = await reply.locator("code").evaluateAll((els) => els.map((e) => ({ t: e.textContent, linked: e.closest("a") !== null })));
    check(code.some((c) => c.t === "git status" && !c.linked), `git status span: ${JSON.stringify(code)}`);
    check(code.some((c) => c.t === "what-now" && !c.linked), `what-now span: ${JSON.stringify(code)}`);
    const fence = reply.locator(".code-box pre code");
    check((await fence.innerText()) === "#what" && (await fence.locator("a").count()) === 0, "the fenced #what is linked");
  } else if (scenario === "09.5") {
    card("ui-render", "Render text");
    const body = [
      "## ui-render",
      "",
      "A [page](https://example.com/page#what) is there.",
      "",
      "Read ui-render, then ui-render_ and x/ui-render.",
    ].join("\n");
    card("holder", "Holder card", body);
    server = await startServer(fakeEnv(script));
    browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
    const el = await bodyOf(page, "holder");
    const h = el.locator("h2");
    check((await h.innerText()) === "ui-render" && (await h.locator("a").count()) === 0, `heading: ${await h.innerHTML()}`);
    const web = el.locator('a[href^="https://example.com"]');
    check((await web.count()) === 1 && (await web.getAttribute("href")) === "https://example.com/page#what", "the web link is not one web link");
    check((await el.locator('a.ref[href*="what"]').count()) === 0, "a card link for what exists");
    const refs = await el.locator("p a.ref").evaluateAll((els) => els.map((e) => ({ text: e.textContent, mono: !!e.querySelector("code"), href: e.getAttribute("href"), after: e.nextSibling?.textContent ?? "" })));
    check(refs.length === 2, `card links in the sentence: ${JSON.stringify(refs)}`);
    check(refs.every((r) => r.text === "#ui-render" && r.mono && /ui-render$/.test(r.href ?? "")), `refs: ${JSON.stringify(refs)}`);
    check((refs[0]?.after ?? "").startsWith(", then "), `after the first: ${refs[0]?.after}`);
    check((refs[1]?.after ?? "").startsWith("_ and x/ui-render."), `after the second: ${refs[1]?.after}`);
    const sentence = await el.locator("p", { hasText: "Read " }).innerText();
    check(sentence === "Read #ui-render, then #ui-render_ and x/ui-render.", `sentence text: ${sentence}`);
  } else throw new Error(`unknown scenario ${scenario}`);
}, async () => {
  await browser?.close();
  await server?.stop();
});
void until;
