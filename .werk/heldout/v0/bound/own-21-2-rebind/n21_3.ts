// v0/21 steps: the card page at its own address, in a real browser on a copy of the base project.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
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
const sh = (args: string[]): string => {
  const r = Bun.spawnSync([process.execPath, cli, ...args], { cwd: work, env: process.env, stdout: "pipe", stderr: "pipe" });
  if (r.exitCode !== 0) throw new Error(`FAIL: werk ${args.join(" ")} exit ${r.exitCode}: ${r.stdout}${r.stderr}`);
  return r.stdout.toString();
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

// A real card takes add and accept; a decided card also needs who decides and a kill criterion.
const real = (id: string, title: string, parent: string, why = `Why of ${id}.`) => {
  sh(["add", id, "--title", title, "--why", why, "--parent", parent]);
  sh(["accept", id, "--actor", "you"]);
};
const decide = (id: string, title: string, parent: string) => {
  real(id, title, parent);
  sh(["edit", id, "--who", "me"]);
  sh(["kill", id, "--form", "revisit"]);
  sh(["status", id, "decided"]);
};

const scratch = mkdtempSync(join(tmpdir(), "werk-s21-"));
const dist = join(scratch, "dist");
const b = Bun.spawnSync([join(root, "node_modules/.bin/vite"), "build", "--config", join(here, "u16_vite.config.ts")], {
  cwd: here,
  env: { ...process.env, WERK_HELDOUT_DIST: dist },
  stdout: "pipe",
  stderr: "pipe",
});
check(b.exitCode === 0, `client build failed: ${b.stdout}${b.stderr}`);

let server: ReturnType<typeof Bun.spawn> | undefined;
let url = "";
async function startServer(port?: string): Promise<void> {
  const args = [join(here, "s21_core.ts"), work, dist, ...(port ? [port] : [])];
  const proc = Bun.spawn([process.execPath, ...args], { cwd: work, stdout: "pipe", stderr: "pipe", env: process.env });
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

// Any colour syntax of the page turns into red, green and blue through one pixel of a canvas.
const rgbOf = (page: Page, css: string) =>
  page.evaluate((c) => {
    const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D;
    ctx.canvas.width = ctx.canvas.height = 1;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, 1, 1);
    ctx.fillStyle = c;
    ctx.fillRect(0, 0, 1, 1);
    const d = ctx.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2]] as number[];
  }, css);
const style = (loc: ReturnType<Page["locator"]>, prop: string) => loc.evaluate((e, p) => getComputedStyle(e).getPropertyValue(p), prop);
const blueish = ([r = 0, g = 0, b = 0]: number[]) => b > r + 30 && b >= g;
const reddish = ([r = 0, g = 0, b = 0]: number[]) => r > g + 15 && r > b + 15;
const marker = (page: Page) => page.evaluate(() => Object.assign(window, { noReload: true }));
const kept = (page: Page) => page.evaluate(() => (window as { noReload?: boolean }).noReload === true);
const tilesOf = (page: Page) => page.locator('[data-section="subcards"] [data-tile]');

let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
let failure: unknown;
try {
  await startServer();
  browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const page = await context.newPage();

  // The text of the page as the server sends it for the typed address, read from the first load.
  const seenAt = async (path: string) => {
    const tab = await context.newPage();
    const res = await tab.goto(`${url}${path}`, { waitUntil: "commit" });
    const html = (await res?.text()) ?? "";
    await tab.close();
    const text = html.replace(/<(script|style)[\s\S]*?<\/\1>/g, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    return { text, at: path };
  };
  const a = await seenAt("/map/no-such-card");
  check(/not found/i.test(a.text), `no not-found page: ${a.text}`);
  check(/not in the map/i.test(a.text), `the page does not say the card is not in the map: "${a.text}"`);
  real("real-card", "A real card", "what");
  const ok = await seenAt("/map/real-card");
  check(!/not found/i.test(ok.text), `the real card shows not found: ${ok.text}`);
  const c = await seenAt("/map/real-card/extra");
  check(/not found/i.test(c.text), `no not-found page for an extra path part: ${c.text}`);
} catch (e) {
  failure = e;
}
try {
  await browser?.close();
} catch {}
await stopServer();
rmSync(scratch, { recursive: true, force: true });
if (failure) {
  console.log(String((failure as Error).stack ?? failure));
  process.exit(1);
}
console.log("ok");
process.exit(0);
