// v0/45 browser steps: a real server on a copy of the base project, Playwright.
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
const card = (id: string, parent: string, title: string, extra: string[] = []) => {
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
const rgb = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number) as number[];
const lum = (c: string) => {
  const ch = rgb(c)
    .slice(0, 3)
    .map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
  return 0.2126 * (ch[0] ?? 0) + 0.7152 * (ch[1] ?? 0) + 0.0722 * (ch[2] ?? 0);
};
const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
};

const LONG = `Counts${" seatsandmore".repeat(40)}`;
let open = "";
if (scenario === "45.1") {
  card("app", "what", "The app");
  card("S", "app", "We bill per seat");
  card("L", "app", "Long one");
  card("I", "app", "Invoicing");
  ok("link", "I", "S", "--type", "depends_on", "--why", "Counts seats");
  ok("link", "I", "L", "--type", "depends_on", "--why", LONG);
  open = "I";
} else if (scenario === "45.2") {
  card("w1", "what", "Requirement one");
  card("w2", "w1", "Requirement sub");
  card("h1", "how", "Rule one");
  card("h2", "h1", "Rule sub");
  card("h3", "how", "Rule other");
} else if (scenario === "45.3") {
  card("checkout-retries", "how", "Checkout retries", [
    "--body",
    "Keep the cart.\n\ntwo tries",
  ]);
  card("pay", "how", "Pay api");
  decide("pay");
  ok("link", "checkout-retries", "pay", "--type", "depends_on", "--why", "old reason text");
  decide("checkout-retries");
  ok("add", "ghost-kid", "--title", "Ghost child", "--why", "Proposed.", "--parent", "checkout-retries");
  ok(
    "propose",
    "checkout-retries",
    "--ops",
    JSON.stringify([
      { tag: "kept", old: "Keep the cart." },
      { tag: "removed", old: "two tries" },
      { tag: "new", new: "three tries" },
    ]),
    "--why-pay",
    "new reason text",
  );
} else if (scenario === "45.4") {
  card("imports", "how", "Imports");
  decide("imports");
  card("legacy-importer", "imports", "Legacy importer");
  card("kid1", "legacy-importer", "Kid one");
  card("kid2", "legacy-importer", "Kid two");
  decide("legacy-importer");
} else if (scenario === "45.5") {
  card("checkout-retries", "how", "Checkout retries");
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
try {
  let up = false;
  for (let i = 0; i < 150 && !up; i++) {
    try {
      up = (await fetch(`${base}/api/status`)).ok;
    } catch {}
    if (!up) await Bun.sleep(100);
  }
  check(up, "the server did not start");
  const context = await browser.newContext({
    viewport: { width: 1200, height: 900 },
    colorScheme: "light",
  });
  const page = await context.newPage();
  const path = () => new URL(page.url()).pathname;
  const go = async (p: string) => {
    await page.goto(`${base}${p}`);
    await page.locator('[data-slot="view"] > *').first().waitFor({ timeout: T });
  };

  if (scenario === "45.1") {
    await go(`/map/${open}`);
    await page.locator('[data-view="card"]').waitFor({ timeout: T });
    const r = await page.evaluate(() => {
      const sec = (n: string) => document.querySelector(`[data-part="${n}"]`) as HTMLElement | null;
      const rows = (n: string) =>
        [...(sec(n)?.querySelectorAll('[data-part="link-row"]') ?? [])].map((row) => {
          const rr = row as HTMLElement;
          const rect = rr.getBoundingClientRect();
          const reasonEl = rr.querySelector('[data-part="reason"]') as HTMLElement | null;
          const rb = reasonEl?.getBoundingClientRect();
          return {
            text: rr.innerText,
            reason: reasonEl?.innerText ?? "",
            left: rect.left,
            right: rect.right,
            rleft: rb?.left ?? 0,
            rright: rb?.right ?? 0,
            scrollW: rr.scrollWidth,
            clientW: rr.clientWidth,
          };
        });
      return {
        refinesHead: sec("refines")?.querySelector("h2")?.textContent ?? null,
        depHead: sec("depends-on")?.querySelector("h2")?.textContent ?? null,
        refines: rows("refines"),
        dep: rows("depends-on"),
        absent: ["alternative-to", "options", "evidence", "dependents", "cited-by"].map((n) => [
          n,
          sec(n) !== null,
        ]),
        headings: [...document.querySelectorAll("h2")].map((h) => h.textContent),
        docW: document.documentElement.scrollWidth,
        winW: window.innerWidth,
      };
    });
    check(r.refinesHead === "Refines", `refines heading ${r.refinesHead}`);
    check(
      r.refines.length === 1 && r.refines[0]?.text.includes("#app") && r.refines[0].text.includes("The app"),
      `refines rows ${JSON.stringify(r.refines)}`,
    );
    check(r.depHead === "Depends on", `depends heading ${r.depHead}`);
    const s = r.dep.find((d) => d.text.includes("#S"));
    check(s, `no #S row: ${JSON.stringify(r.dep)}`);
    check(s.text.includes("We bill per seat"), `S title: ${s.text}`);
    check(s.reason.includes("Counts seats"), `S reason: ${s.reason}`);
    for (const [n, present] of r.absent as [string, boolean][]) {
      if (n === "options") continue; // I has option I:opt0? none added; still checked below
      check(!present, `list ${n} shows for a link type the card does not have`);
    }
    check(!r.headings.includes("Options"), "Options list shows");
    const l = r.dep.find((d) => d.text.includes("#L"));
    check(l, "no #L row");
    check(l.reason.length > 300, `long reason short: ${l.reason.length}`);
    check(l.rright <= l.right + 1 && l.rleft >= l.left - 1, `reason leaves row: ${JSON.stringify(l)}`);
    check(l.scrollW <= l.clientW + 1, `row overflows: ${l.scrollW} > ${l.clientW}`);
    check(r.docW <= r.winW + 1, `page scrolls sideways ${r.docW} > ${r.winW}`);
  } else if (scenario === "45.2") {
    await page.goto(`${base}/map`);
    await page.locator('[data-view="home"]').waitFor({ timeout: T });
    const r = await page.evaluate(() => {
      const col = (n: string) => document.querySelector(`[data-root="${n}"]`) as HTMLElement | null;
      const info = (n: string) => {
        const c = col(n);
        const b = c?.getBoundingClientRect();
        return {
          left: b?.left ?? 0,
          width: b?.width ?? 0,
          text: c?.innerText ?? "",
          tiles: [...(c?.querySelectorAll('[data-part="tiles"] a') ?? [])].map(
            (a) => (a as HTMLElement).innerText,
          ),
          root: (c?.querySelector('[data-part="root"] h2') as HTMLElement | null)?.innerText ?? "",
          why: (c?.querySelector('[data-part="why"]') as HTMLElement | null)?.innerText ?? "",
          count: (c?.querySelector('[data-part="count"]') as HTMLElement | null)?.innerText ?? "",
        };
      };
      return { what: info("what"), how: info("how") };
    });
    check(r.what.left < r.how.left, "what is not left of how");
    check(Math.abs(r.what.width - r.how.width) < 2, `widths ${r.what.width} vs ${r.how.width}`);
    check(r.what.root.includes("What") && r.what.why.includes("Every requirement"), `what card ${JSON.stringify(r.what)}`);
    check(r.how.root.includes("How") && r.how.why.includes("Every build rule"), `how card ${JSON.stringify(r.how)}`);
    check(/\d+ cards?/.test(r.what.text), `what counts: ${r.what.text}`);
    check(/\d+ cards?/.test(r.how.text), `how counts: ${r.how.text}`);
    check(r.what.tiles.some((t) => t.includes("Requirement one")), `what tiles ${JSON.stringify(r.what.tiles)}`);
    check(r.how.tiles.some((t) => t.includes("Rule one")), `how tiles ${JSON.stringify(r.how.tiles)}`);
    check(r.how.tiles.some((t) => t.includes("Rule other")), "how tiles lack Rule other");
    await page.locator('[data-root="how"] [data-part="tiles"] a', { hasText: "Rule one" }).click();
    await page.waitForURL(/\/map\/h1$/, { timeout: T });
    await page.locator('[data-view="card"]').waitFor({ timeout: T });
    const crumbs = page.locator('[data-part="crumbs"] nav > *:not([aria-hidden])');
    const texts = (await crumbs.allTextContents()).map((s) => s.trim()).filter(Boolean);
    check(/^home$/i.test(texts[0] ?? ""), `crumbs ${JSON.stringify(texts)}`);
    await page.goBack();
    await page.locator('[data-view="home"]').waitFor({ timeout: T });
    check(path() === "/map", `after Back ${path()}`);
  } else if (scenario === "45.3") {
    const scene = async () => {
      return page.evaluate(() => {
        const bgOf = (el: Element | null): string => {
          let e: Element | null = el;
          while (e) {
            const c = getComputedStyle(e).backgroundColor;
            if (!/rgba\(\s*0,\s*0,\s*0,\s*0\s*\)|transparent/.test(c)) return c;
            e = e.parentElement;
          }
          return "rgb(255,255,255)";
        };
        const ins = [...document.querySelectorAll('[data-view="card"] ins[data-change="added"]')];
        const del = [...document.querySelectorAll('[data-view="card"] del[data-change="removed"]')];
        const pick = (els: Element[], t: string) => els.find((e) => (e.textContent ?? "").includes(t));
        const st = (e: Element | undefined) =>
          e
            ? {
                text: e.textContent,
                color: getComputedStyle(e).color,
                bg: getComputedStyle(e).backgroundColor,
                under: bgOf(e.parentElement),
                eff: bgOf(e),
                deco: getComputedStyle(e).textDecorationLine,
              }
            : null;
        const ghost = document.querySelector('[data-view="card"] [data-ghost]');
        const reasonIns = pick(
          [...document.querySelectorAll('[data-pending-reason] ins')],
          "new reason",
        );
        const reasonDel = pick([...document.querySelectorAll('[data-pending-reason] del')], "old reason");
        return {
          added: st(pick(ins, "three tries")),
          removed: st(pick(del, "two tries")),
          reasonIns: st(reasonIns),
          reasonDel: st(reasonDel),
          ghost: ghost
            ? {
                text: (ghost as HTMLElement).innerText,
                border: getComputedStyle(ghost).borderTopColor,
                bg: getComputedStyle(ghost).backgroundColor,
                color: getComputedStyle(ghost).color,
                style: getComputedStyle(ghost).borderTopStyle,
              }
            : null,
          pageBg: getComputedStyle(document.body).backgroundColor,
          marker: (window as unknown as { marker?: string }).marker,
        };
      });
    };
    await go("/map/checkout-retries");
    await page.locator('[data-view="card"]').waitFor({ timeout: T });
    await page.evaluate(() => {
      (window as unknown as { marker: string }).marker = "same";
    });
    const light = await scene();
    check(light.added, "no added words 'three tries' drawn");
    check(light.removed, "no removed words 'two tries' drawn");
    const [ar, ag, ab] = [...rgb(light.added.bg), ...rgb(light.added.color)].length ? [0, 0, 0] : [0, 0, 0];
    void ar; void ag; void ab;
    const blue = (c: string) => {
      const [r = 0, g = 0, b = 0, a = 1] = rgb(c);
      return a > 0 && b > r && b >= g && b > 100;
    };
    const red = (c: string) => {
      const [r = 0, g = 0, b = 0] = rgb(c);
      return r > g && r > b;
    };
    check(
      blue(light.added.bg) || blue(light.added.color),
      `added is not blue: ${JSON.stringify(light.added)}`,
    );
    check(red(light.removed.color), `removed is not red: ${JSON.stringify(light.removed)}`);
    check(light.ghost, "no ghost drawn on the page");
    check(light.ghost.text.includes("Ghost child"), `ghost text ${light.ghost.text}`);
    check(
      blue(light.ghost.border) || blue(light.ghost.bg),
      `ghost not blue: ${JSON.stringify(light.ghost)}`,
    );
    check(light.reasonDel, "no struck old reason");
    check(light.reasonDel.deco.includes("line-through"), "old reason is not struck");
    check(light.reasonIns, "no marked new reason");
    check(light.removed.deco.includes("line-through"), "removed words not struck");
    const lightBg = light.pageBg;
    await page.emulateMedia({ colorScheme: "dark" });
    await page.waitForFunction(
      (prev) => getComputedStyle(document.body).backgroundColor !== prev,
      lightBg,
      { timeout: 3000 },
    );
    const dark = await scene();
    check(dark.marker === "same", "the page reloaded on the theme switch");
    check(lum(dark.pageBg) < 0.2, `page is not dark: ${dark.pageBg}`);
    check(dark.added && dark.removed && dark.ghost, "marks gone in dark");
    check(
      blue(dark.added!.bg) || blue(dark.added!.color),
      `dark added not blue: ${JSON.stringify(dark.added)}`,
    );
    check(red(dark.removed!.color), `dark removed not red: ${JSON.stringify(dark.removed)}`);
    check(
      contrast(dark.added!.color, dark.added!.eff) >= 3,
      `dark added unreadable: ${JSON.stringify(dark.added)}`,
    );
    check(
      contrast(dark.removed!.color, dark.removed!.eff) >= 3,
      `dark removed unreadable: ${JSON.stringify(dark.removed)}`,
    );
    check(
      contrast(dark.ghost!.color, dark.ghost!.bg) >= 3,
      `dark ghost unreadable: ${JSON.stringify(dark.ghost)}`,
    );
    check(
      blue(dark.ghost!.border) || blue(dark.ghost!.bg),
      `dark ghost not blue: ${JSON.stringify(dark.ghost)}`,
    );
  } else if (scenario === "45.4") {
    await go("/map/legacy-importer");
    await page.locator('[data-view="card"]').waitFor({ timeout: T });
    check((await page.locator('[data-part="confirm"]').count()) === 0, "confirm open before click");
    await page.locator('[data-view="card"] [data-action="remove"]').first().click();
    const conf = page.locator('[data-part="confirm"]');
    await conf.waitFor({ timeout: T });
    const inCard = await conf.evaluate((el) => !!el.closest('[data-view="card"]'));
    check(inCard, "the confirmation is not inside the card");
    const sub = conf.locator('[data-answer="subtree"]');
    const only = conf.locator('[data-answer="only"]');
    const cancel = conf.locator('[data-answer="cancel"]');
    check((await sub.count()) === 1, "no remove-with-subtree answer");
    check(/subtree/i.test((await sub.textContent()) ?? ""), "subtree answer text");
    check((await only.count()) === 1, "no remove-only answer");
    check(((await only.textContent()) ?? "").includes("Imports"), `only answer: ${await only.textContent()}`);
    check((await cancel.count()) === 1, "no cancel answer");
    await cancel.click();
    await page.locator('[data-part="confirm"]').waitFor({ state: "detached", timeout: T });
    check(path() === "/map/legacy-importer", `path ${path()}`);
    check((await page.locator('[data-view="card"]').count()) === 1, "card page gone");
    const shown = ok("show", "legacy-importer");
    check(/Legacy importer/.test(shown), "card left the map");
    check(!/^removed/m.test(ok("removed")) || !ok("removed").includes("legacy-importer"), "card was removed");
  } else if (scenario === "45.5") {
    const look = async () =>
      page.evaluate(() => ({
        bg: getComputedStyle(document.body).backgroundColor,
        color: getComputedStyle(document.body).color,
        h1: (document.querySelector("h1") as HTMLElement | null)?.style.color ?? "",
      }));
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await go("/map/checkout-retries");
      const ref = await look();
      const res = await page.goto(`${base}/map/does-not-exist`);
      await page.locator('[data-view="not-found"]').waitFor({ timeout: T });
      const body = await page.locator("body").innerText();
      void res;
      check(/not in the map|holds no card|not found/i.test(body), `text: ${body.slice(0, 200)}`);
      check(body.includes("does-not-exist"), "id not named");
      const nf = await look();
      check(nf.bg === ref.bg && nf.color === ref.color, `${scheme} theme differs: ${JSON.stringify([ref, nf])}`);
    }
    const res = await page.goto(`${base}/map/checkout-retries/extra`);
    await page.waitForLoadState("networkidle");
    const body = ((await page.locator("body").innerText()) ?? "").toLowerCase();
    void res;
    check(/not found/.test(body), `extra text: ${body.slice(0, 200)}`);
  }
} catch (e) {
  failure = e;
}
await browser.close();
server.kill();
if (failure) {
  console.log(String((failure as Error).stack ?? failure));
  process.exit(1);
}
console.log("ok");
process.exit(0);
