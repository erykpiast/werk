import { chromium } from "@playwright/test";

const root = process.env.WERK_ROOT as string;
const work = process.env.WERK_WORK as string;
const scenario = process.argv[2] as string;
const main = `${root}/server/cli/main.ts`;
const env = { ...process.env };
const T = 10000;
function check(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`FAIL: ${msg}`);
}
async function freePort(): Promise<number> {
  const s = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  const p = s.port;
  s.stop(true);
  return p;
}
const port = await freePort();
const base = `http://127.0.0.1:${port}`;
const server = Bun.spawn([process.execPath, main, "serve", "--dev", "--port", String(port)], {
  cwd: work,
  stdout: "pipe",
  stderr: "pipe",
  env,
});
const LIGHT = { surface: "rgb(255, 255, 255)", fg: "rgb(23, 23, 23)", muted: "rgb(115, 115, 115)" };
const DARK = { surface: "rgb(15, 15, 16)", fg: "rgb(237, 237, 238)", muted: "rgb(154, 154, 162)" };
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
  const context = await browser.newContext({ viewport: { width: 1200, height: 800 } });
  const page = await context.newPage();
  const open = async () => {
    await page.goto(`${base}/v/map`);
    await page.locator('[data-view="home"]').waitFor({ timeout: T });
  };
  const read = () =>
    page.evaluate(() => {
      const body = getComputedStyle(document.body);
      const app = getComputedStyle(document.querySelector("#root > div") as Element);
      const card = document.querySelector('[data-view="home"]') as Element;
      const muted = card.querySelector('[class*="text-muted"], [data-part="count"]');
      const link = card.querySelector("a");
      return {
        bodyBg: body.backgroundColor,
        bodyFg: body.color,
        appBg: app.backgroundColor,
        appFg: app.color,
        linkFg: link ? getComputedStyle(link).color : null,
        muted: muted ? getComputedStyle(muted).color : null,
      };
    });
  const lum = (c: string) => {
    const [r = 0, g = 0, b = 0] = (c.match(/\d+/g) ?? []).map(Number);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };

  if (scenario === "43.1") {
    await page.emulateMedia({ colorScheme: "dark" });
    await open();
    const c = await read();
    check(c.bodyBg === DARK.surface, `body background ${c.bodyBg}`);
    check(c.appBg === DARK.surface, `app background ${c.appBg}`);
    check(c.bodyFg === DARK.fg && c.appFg === DARK.fg, `text ${c.bodyFg} / ${c.appFg}`);
    check(c.muted !== null, "no muted text element on the home");
    check(c.muted === DARK.muted, `muted text ${c.muted}, dark role ${DARK.muted}`);
    check(c.muted !== LIGHT.muted, "muted text has the light value");
    check(lum(c.muted as string) > lum(c.appBg), "muted text is not lighter than the background");
  } else if (scenario === "43.2") {
    await page.emulateMedia({ colorScheme: "light" });
    await open();
    const composer = page.getByRole("textbox", { name: "Message" });
    await composer.waitFor({ timeout: T });
    await composer.pressSequentially("my draft text");
    await page.evaluate(() => {
      (window as unknown as { marker: string }).marker = "same-document";
    });
    const light = await read();
    check(
      light.bodyBg === LIGHT.surface && light.appBg === LIGHT.surface,
      `light bg ${light.bodyBg}`,
    );
    check(light.appFg === LIGHT.fg, `light text ${light.appFg}`);
    await page.emulateMedia({ colorScheme: "dark" });
    await page.waitForFunction(
      (bg) => getComputedStyle(document.body).backgroundColor === bg,
      DARK.surface,
      { timeout: T },
    );
    const dark = await read();
    check(dark.appBg === DARK.surface && dark.bodyBg === DARK.surface, `dark bg ${dark.appBg}`);
    check(dark.appFg === DARK.fg && dark.bodyFg === DARK.fg, `dark text ${dark.appFg}`);
    const marker = () => page.evaluate(() => (window as unknown as { marker?: string }).marker);
    check((await marker()) === "same-document", "the page reloaded");
    check(
      (await composer.inputValue()) === "my draft text",
      `draft: ${await composer.inputValue()}`,
    );
    await page.emulateMedia({ colorScheme: "light" });
    await page.waitForFunction(
      (bg) => getComputedStyle(document.body).backgroundColor === bg,
      LIGHT.surface,
      { timeout: T },
    );
    const back = await read();
    check(
      back.appBg === LIGHT.surface && back.appFg === LIGHT.fg,
      `light again ${back.appBg} ${back.appFg}`,
    );
    check((await marker()) === "same-document", "the page reloaded on the way back");
    const toggles = await page
      .locator('button, [role="switch"], [role="button"], input[type="checkbox"]')
      .evaluateAll((els) =>
        els
          .map((e) => `${e.getAttribute("aria-label") ?? ""} ${e.textContent ?? ""}`)
          .filter((t) => /theme|dark|light|appearance|colou?r scheme/i.test(t)),
      );
    check(toggles.length === 0, `theme toggle found: ${JSON.stringify(toggles)}`);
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
