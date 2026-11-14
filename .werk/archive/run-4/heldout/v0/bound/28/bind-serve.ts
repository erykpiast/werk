import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "@playwright/test";
import { withProject } from "../tests/helpers/project.ts";

export const MAIN = resolve(import.meta.dir, "../server/cli/main.ts");

export type Running = { child: ReturnType<typeof Bun.spawn>; url: string; port: number };

/** Starts `werk serve` and waits for the line that names its address. */
export async function startServe(main: string, cwd: string, args: string[] = ["--port", "0"], bunArgs: string[] = []): Promise<Running> {
  const child = Bun.spawn(["bun", ...bunArgs, main, "serve", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  const reader = (child.stdout as ReadableStream<Uint8Array>).getReader();
  const decoder = new TextDecoder();
  let seen = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) throw new Error(`the server ended before it listened: ${seen}`);
    seen += decoder.decode(value);
    const match = seen.match(/serving at (http:\/\/127\.0\.0\.1:(\d+))/);
    if (match) return { child, url: match[1] as string, port: Number(match[2]) };
  }
}

export const withMap = (body: (dir: string) => Promise<void>) =>
  withProject(async (dir) => {
    mkdirSync(join(dir, ".werk"));
    await body(dir);
  });

export const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

export async function until<T>(read: () => Promise<T>, done: (v: T) => boolean, ms = 10000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read().catch(() => undefined as T);
    if (value !== undefined && done(value)) return value;
    if (Date.now() > end) throw new Error("timed out");
    await Bun.sleep(100);
  }
}

export async function werkIn(cwd: string, ...args: string[]) {
  const child = Bun.spawn(["bun", MAIN, ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  return { out, err, code };
}

export async function tokenOf(url: string): Promise<string> {
  const page = await (await fetch(url)).text();
  const token = page.match(/name="werk-token" content="([0-9a-f]+)"/)?.[1];
  if (!token) throw new Error("the page carries no token");
  return token;
}

/** A person's browser tab on the page. */
export async function withTab<T>(url: string, body: (page: import("@playwright/test").Page) => Promise<T>): Promise<T> {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(url);
    return await body(page);
  } finally {
    await browser.close();
  }
}

export async function stop(run: Running) {
  run.child.kill();
  await run.child.exited;
}
