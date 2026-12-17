// Shared by fork F browser scripts: serve the folder with the checkout's core and a built client, and open a browser.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Browser } from "@playwright/test";

export const root = process.env.WERK_ROOT as string;
export const work = process.env.WERK_WORK as string;
export const dist = process.env.WERK_DIST as string;
export const here = process.env.WERK_HERE as string;
export const cli = `${root}/core/program/src/cli.ts`;
export const T = 10000;
export const check = (cond: unknown, msg: string): void => {
  if (!cond) throw new Error(`FAIL: ${msg}`);
};
export const logPath = join(work, ".werk", "log.jsonl");
export const logLines = (): any[] =>
  readFileSync(logPath, "utf8").trim().split("\n").map((l) => JSON.parse(l));

/** Stops the core that the command line started for the folder, so the core with the built client can take the map. */
export async function stopLazyCore(): Promise<void> {
  const info = join(work, ".werk", "core.json");
  if (!(await Bun.file(info).exists())) return;
  const pid = Number(/"pid":(\d+)/.exec(await Bun.file(info).text())?.[1]);
  if (!pid) return;
  try {
    process.kill(pid, "SIGTERM");
  } catch {}
  for (let i = 0; i < 100; i++) {
    try {
      process.kill(pid, 0);
    } catch {
      return;
    }
    await Bun.sleep(100);
  }
}

export async function serve(): Promise<{ url: string; server: ReturnType<typeof Bun.spawn> }> {
  await stopLazyCore();
  const server = Bun.spawn([process.execPath, `${here}/hb_core.ts`, work, dist], { cwd: work, stdout: "pipe", stderr: "pipe", env: process.env });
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
    void pump(server.stdout as ReadableStream<Uint8Array>);
    void pump(server.stderr as ReadableStream<Uint8Array>);
  });
  return { url, server };
}

/** Runs a scenario body with a served map and a page; prints PASS or the failure and exits. */
export async function run(body: (ctx: { url: string; page: import("@playwright/test").Page }) => Promise<void>): Promise<never> {
  let server: ReturnType<typeof Bun.spawn> | undefined;
  let browser: Browser | undefined;
  let failure: unknown;
  try {
    const s = await serve();
    server = s.server;
    browser = await chromium.launch();
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
    await body({ url: s.url, page });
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
}
