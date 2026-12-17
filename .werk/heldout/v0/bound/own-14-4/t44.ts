import { chromium } from "@playwright/test";

const root = process.env.WERK_ROOT as string;
const work = process.env.WERK_WORK as string;
const scenario = process.argv[2] as string;
const main = `${root}/server/cli/main.ts`;
const T = 10000;
function check(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`FAIL: ${msg}`);
}
const ok = (...args: string[]): string => {
  const r = Bun.spawnSync([process.execPath, main, ...args], { cwd: work });
  if (r.exitCode !== 0)
    throw new Error(`FAIL: werk ${args.join(" ")} exit ${r.exitCode}: ${r.stdout}${r.stderr}`);
  return r.stdout.toString();
};
const card = (id: string, parent = "what", title = `Card ${id}`, extra: string[] = []) => {
  ok("add", id, "--title", title, "--why", `Why of ${id}.`, "--parent", parent, ...extra);
  ok("accept", id, "--actor", "you");
};
const decide = (id: string) => {
  ok("who", id, "me");
  ok("add", `${id}:opt0`, "--kind", "option", "--title", `Other way for ${id}`, "--why_not", "Too slow");
  ok("link", `${id}:opt0`, id, "--type", "alternative_to");
  ok("accept", `${id}:opt0`, "--actor", "you");
  ok("kill", id, "--form", "manual", "--text", `Review ${id} when the constraint changes`);
  ok("status", id, "decided");
};
async function freePort(): Promise<number> {
  const s = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  const p = s.port;
  s.stop(true);
  return p;
}

// Build the map of the scenario in the work copy.
let open = "";
if (scenario === "44.1") {
  card("a");
  decide("a");
  card("b");
  ok("link", "b", "a", "--type", "depends_on", "--why", "b holds only while a holds");
  decide("b");
  card("c", "b");
  ok("reopen", "a", "--why", "a no longer holds");
  const shown = ok("show", "b");
  check(/stale/i.test(shown), `b is not stale: ${shown}`);
  check(/status: decided/.test(shown), `b is not decided: ${shown}`);
  open = "b";
} else if (scenario === "44.2") {
  card("p");
  decide("p");
  const long = `L${"x".repeat(198)}Z`;
  check(long.length === 200, "title length");
  card("long", "p", long);
  card("short", "p", "Short");
  open = "p";
} else if (scenario === "44.3") {
  card("k");
  decide("k");
  card("c-open", "k");
  card("c-proto", "k", "Card c-proto", ["--status", "proto"]);
  card("c-dec", "k");
  decide("c-dec");
  card("c-unch", "k", "Card c-unch", ["--who", "you", "--unchallenged", "No option was weighed"]);
  ok("kill", "c-unch", "--form", "manual", "--text", "Review c-unch when the constraint changes");
  ok("status", "c-unch", "decided");
  card("c-base", "k");
  decide("c-base");
  card("c-stale", "k");
  ok("link", "c-stale", "c-base", "--type", "depends_on", "--why", "c-stale needs c-base");
  decide("c-stale");
  ok("reopen", "c-base", "--why", "base changed");
  card("c-post", "k");
  decide("c-post");
  ok("reopen", "c-post", "--reason", "postponed", "--why", "later");
  open = "k";
} else if (scenario === "44.4") {
  card("known");
  open = "known";
}

const port = await freePort();
const base = `http://127.0.0.1:${port}`;
const server = Bun.spawn([process.execPath, main, "serve", "--dev", "--port", String(port)], {
  cwd: work,
  stdout: "pipe",
  stderr: "pipe",
  env: { ...process.env },
});
const browser = await chromium.launch();
let failure: unknown;
const lum = (c: string) => {
  const [r = 0, g = 0, b = 0] = (c.match(/[\d.]+/g) ?? []).map(Number);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const rgb = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number) as number[];
try {
  let up = false;
  for (let i = 0; i < 150 && !up; i++) {
    try {
      up = (await fetch(`${base}/api/status`)).ok;
    } catch {}
    if (!up) await Bun.sleep(100);
  }
  check(up, "the server did not start");
  const viewport = scenario === "44.2" ? { width: 1200, height: 900 } : { width: 1200, height: 800 };
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const goCard = async (id: string) => {
    await page.goto(`${base}/map/${encodeURIComponent(id)}`);
    await page.locator('[data-slot="view"] > *').first().waitFor({ timeout: T });
  };

  if (scenario === "44.1") {
    await goCard(open);
    await page.locator('[data-view="card"]').waitFor({ timeout: T });
    const r = await page.evaluate(() => {
      const hero = document.querySelector('[data-part="hero"]') as HTMLElement;
      const h1 = hero.querySelector("h1") as HTMLElement;
      const icon = h1.querySelector("svg[data-icon]") as SVGElement | null;
      const title = h1.querySelector("svg + *") as HTMLElement | null;
      const tags = [...hero.querySelectorAll("[data-tag]")].map((t) => [
        t.getAttribute("data-tag"),
        t.textContent,
      ]);
      return {
        iconKind: icon?.getAttribute("data-icon") ?? null,
        iconFirst: icon !== null && h1.firstElementChild === icon,
        iconColour: icon ? getComputedStyle(icon).color : "",
        titleText: title?.textContent ?? "",
        tags,
        heroBg: getComputedStyle(hero).backgroundColor,
        killRows: document.querySelectorAll('[data-part="kill-row"]').length,
        tiles: document.querySelectorAll('[data-part="tiles"] a').length,
        heroStale: hero.hasAttribute("data-stale"),
      };
    });
    check(r.iconKind === "decided", `hero icon ${r.iconKind}`);
    check(r.iconFirst, "the icon is not before the title");
    check(r.titleText.includes("Card b"), `title ${r.titleText}`);
    const [ir, ig, ib] = rgb(r.iconColour);
    check(ig! > ir! && ig! > ib!, `icon colour ${r.iconColour} is not green`);
    check(
      r.tags.some(([n, t]) => n === "stale" && t === "stale"),
      `tags ${JSON.stringify(r.tags)}`,
    );
    const [br, bg, bb, ba] = rgb(r.heroBg);
    check(ba === undefined || ba > 0, `hero background ${r.heroBg} is transparent`);
    check(br! > bg! && br! > bb!, `hero background ${r.heroBg} has no red tint`);
    check(r.killRows > 0, "no kill rows");
    check(r.tiles > 0, "no sub-card tiles");
  } else if (scenario === "44.2") {
    await goCard(open);
    await page.locator('[data-part="tiles"] a').nth(1).waitFor({ timeout: T });
    const r = await page.evaluate(() => {
      const tiles = [...document.querySelectorAll('[data-part="sub-cards"] [data-part="tiles"] a')];
      const info = tiles.map((t) => {
        const title = t.querySelector('[data-part="tile-title"] [title]') as HTMLElement;
        const cs = getComputedStyle(title);
        const lh = parseFloat(cs.lineHeight) || title.getBoundingClientRect().height;
        return {
          text: title.textContent ?? "",
          attr: title.getAttribute("title") ?? "",
          overflow: cs.textOverflow,
          ws: cs.whiteSpace,
          scrollW: title.scrollWidth,
          clientW: title.clientWidth,
          h: title.getBoundingClientRect().height,
          lh,
          tileH: t.getBoundingClientRect().height,
          bottom: t.getBoundingClientRect().bottom,
        };
      });
      const hero = document.querySelector('[data-part="hero"]') as HTMLElement;
      const pane = document.querySelector('[data-pane="left"]') as HTMLElement;
      return {
        info,
        heroTop: hero.getBoundingClientRect().top,
        heroBottom: hero.getBoundingClientRect().bottom,
        paneScroll: pane.scrollTop,
        innerH: window.innerHeight,
      };
    });
    const long = r.info.find((i) => i.text.startsWith("Lxxx"));
    const short = r.info.find((i) => i.text === "Short");
    check(long && short, `tiles ${JSON.stringify(r.info.map((i) => i.text.slice(0, 12)))}`);
    check(long!.ws === "nowrap", `white-space ${long!.ws}`);
    check(long!.overflow === "ellipsis", `text-overflow ${long!.overflow}`);
    check(long!.scrollW > long!.clientW, "the long title does not overflow its box (no ellipsis)");
    check(long!.h < long!.lh * 1.5, `title height ${long!.h} is more than one line`);
    check(long!.tileH === short!.tileH, `tile heights ${long!.tileH} vs ${short!.tileH}`);
    check(long!.attr.length === 200 && long!.attr === long!.text, `title attribute length ${long!.attr.length}`);
    // Hover the title: the full text is its tooltip.
    const el = page.locator('[data-part="tile-title"] [title^="Lxxx"]');
    await el.hover();
    check(((await el.getAttribute("title")) ?? "").length === 200, "hover title is not the full text");
    check(r.paneScroll === 0 && r.heroTop >= 0, "the page is scrolled");
    check(r.heroBottom <= r.innerH, `hero bottom ${r.heroBottom} is below the 900px window`);
    check(long!.bottom <= r.innerH, `first row of tiles ends at ${long!.bottom}, below 900`);
  } else if (scenario === "44.3") {
    const scripts = await (await fetch(`${base}/api/card/${open}`)).text();
    check(!/<script/i.test(scripts), "the card HTML from the server holds a script");
    const assertPage = async (label: string) => {
      await page.locator('[data-view="card"]').waitFor({ timeout: T });
      const r = await page.evaluate(() => {
        const q = (s: string) => document.querySelectorAll(s).length;
        const count = document.querySelector('[data-part="count"]') as HTMLElement | null;
        const items = count
          ? [...count.children].slice(2).map((s) => {
              const mark = s.querySelector("[data-status],[data-mark]");
              return {
                shape: mark?.hasAttribute("data-status") ? "dot" : "ring",
                name: mark?.getAttribute("data-status") ?? mark?.getAttribute("data-mark"),
                text: s.textContent?.trim(),
              };
            })
          : [];
        const total = count ? (count.children[1] as HTMLElement).textContent : null;
        const post = [...document.querySelectorAll('[data-part="tiles"] a')].find((a) =>
          a.querySelector('[data-part="id"]')?.textContent === "c-post",
        ) as HTMLElement | undefined;
        const marks = post ? [...post.querySelectorAll('[data-part="mark"]')].map((m) => m.textContent) : null;
        return {
          hero: q('[data-part="hero"]'),
          kill: q('[data-part="kill-row"]'),
          tiles: q('[data-part="tiles"] a'),
          count: q('[data-part="count"]'),
          items,
          total,
          scriptsInView: q('[data-slot="view"] script'),
          postStriped: post?.hasAttribute("data-striped") ?? null,
          postBg: post ? getComputedStyle(post).backgroundImage : null,
          marks,
        };
      });
      check(r.hero === 1 && r.kill > 0 && r.tiles >= 6 && r.count === 1, `${label}: ${JSON.stringify(r)}`);
      check(r.total === "7 cards", `${label}: total ${r.total}`);
      const names = r.items.map((i) => `${i.shape}:${i.name}`);
      check(
        JSON.stringify(names) ===
          JSON.stringify([
            "dot:open",
            "dot:proto",
            "dot:decided",
            "ring:unchallenged",
            "ring:stale",
            "ring:postponed",
          ]),
        `${label}: count line ${JSON.stringify(r.items)}`,
      );
      check(r.postStriped && /gradient/.test(r.postBg ?? ""), `${label}: postponed tile has no stripes (${r.postBg})`);
      check(r.marks?.includes("postponed"), `${label}: postponed tile marks ${JSON.stringify(r.marks)}`);
      check(r.scriptsInView === 0, `${label}: script inside the view`);
    };
    await goCard(open);
    await assertPage("first load");
    await page.reload();
    await goCard(open);
    await assertPage("reload");
    // Themes: no element's colour belongs to the other theme.
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.waitForTimeout(200);
      const r = await page.evaluate(() => {
        const bad: string[] = [];
        const view = document.querySelector('[data-slot="view"]') as HTMLElement;
        const parse = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number);
        const L = (c: number[]) => 0.2126 * (c[0] ?? 0) + 0.7152 * (c[1] ?? 0) + 0.0722 * (c[2] ?? 0);
        const back = (el: Element) => {
          let e: Element | null = el;
          while (e) {
            const c = parse(getComputedStyle(e).backgroundColor);
            if (c.length >= 3 && (c[3] === undefined || c[3] > 0.5)) return c;
            e = e.parentElement;
          }
          return [255, 255, 255];
        };
        const bodyBg = parse(getComputedStyle(document.body).backgroundColor);
        for (const el of view.querySelectorAll("*")) {
          if (el.closest("svg")) continue;
          const cs = getComputedStyle(el);
          const own = [...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? "").trim() !== "");
          const bg = back(el);
          if (own) {
            const fg = parse(cs.color);
            const hi = Math.max(L(fg), L(bg));
            const lo = Math.min(L(fg), L(bg));
            if ((hi + 12) / (lo + 12) < 1.8) bad.push(`low contrast ${el.tagName} ${cs.color} on ${bg}`);
          }
          const own_bg = parse(cs.backgroundColor);
          const skip = el.hasAttribute("data-seg") || el.hasAttribute("data-status") || el.hasAttribute("data-mark");
          if (!skip && own_bg.length >= 3 && (own_bg[3] === undefined || own_bg[3] > 0.5)) {
            // A box surface must sit near the page surface in the same theme.
            if (Math.abs(L(own_bg) - L(bodyBg)) > 90 && !cs.backgroundColor.includes("0.")) {
              bad.push(`surface ${el.tagName} ${cs.backgroundColor} against page ${getComputedStyle(document.body).backgroundColor}`);
            }
          }
        }
        return { bad, bodyBg: getComputedStyle(document.body).backgroundColor };
      });
      const dark = scheme === "dark";
      check(dark ? lum(r.bodyBg) < 80 : lum(r.bodyBg) > 200, `${scheme}: page background ${r.bodyBg}`);
      check(r.bad.length === 0, `${scheme}: ${r.bad.slice(0, 5).join("; ")}`);
    }
  } else if (scenario === "44.4") {
    await goCard("known");
    await page.locator('[data-view="card"]').waitFor({ timeout: T });
    const notFound = async (path: string) => {
      const res = await page.goto(`${base}${path}`);
      await page.waitForTimeout(1500);
      const r = await page.evaluate(() => ({
        text: document.body.innerText,
        hero: document.querySelectorAll('[data-part="hero"]').length,
        kill: document.querySelectorAll('[data-part="kill"], [data-part="kill-row"]').length,
        tiles: document.querySelectorAll('[data-part="tiles"] a, [data-part="sub-cards"]').length,
      }));
      return { status: res?.status(), ...r };
    };
    const extra = await notFound("/map/known/extra");
    check(/not found/i.test(extra.text), `extra path: status ${extra.status}, text ${JSON.stringify(extra.text.slice(0, 200))}`);
    check(extra.hero === 0 && extra.kill === 0 && extra.tiles === 0, `extra path draws a card: ${JSON.stringify(extra)}`);
    const missing = await notFound("/map/does-not-exist");
    check(/not found/i.test(missing.text), `missing id: status ${missing.status}, text ${JSON.stringify(missing.text.slice(0, 200))}`);
    check(missing.hero === 0 && missing.kill === 0 && missing.tiles === 0, `missing id draws a card: ${JSON.stringify(missing)}`);
  }
} catch (e) {
  failure = e;
} finally {
  await browser.close();
  server.kill();
}
if (failure) {
  console.error(String((failure as Error).message ?? failure));
  process.exit(1);
}
console.log(`pass ${scenario}`);
