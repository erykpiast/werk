import { readFileSync, writeFileSync } from "node:fs";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { withHome } from "../tests/helpers/home.ts";

export { withHome };
export const CHECKOUT = resolve(import.meta.dir, "..");
export const MAIN = join(CHECKOUT, "server/cli/main.ts");

export type Server = { child: ReturnType<typeof Bun.spawn>; url: string; pid?: number };

export async function sh(cwd: string, main: string, args: string[], env: Record<string, string> = {}) {
  const child = Bun.spawn(["bun", main, ...args], { cwd, stdout: "pipe", stderr: "pipe", env: { ...process.env, ...env } });
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  return { out, err, code };
}
export const werk = (cwd: string, ...args: string[]) => sh(cwd, MAIN, args);

/** Runs a body in a fresh scratch folder. */
export async function scratch<T>(body: (dir: string) => Promise<T>): Promise<T> {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "werk-b-")));
  try {
    return await body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** A folder with a git repository and a card per entry of `cards`. */
export async function folder(path: string, cards: [string, string][] = [], git = true) {
  mkdirSync(path, { recursive: true });
  if (git) Bun.spawnSync(["git", "init", "--quiet"], { cwd: path });
  if (git) mkdirSync(join(path, ".werk"), { recursive: true });
  for (const [id, title] of cards) {
    const r = await werk(path, "add", id, "--title", title);
    if (r.code !== 0) throw new Error(`werk add failed: ${r.out}${r.err}`);
  }
}

export async function startServer(cwd: string, env: Record<string, string>, opts: { main?: string; bunArgs?: string[]; port?: string } = {}): Promise<Server> {
  const child = Bun.spawn(["bun", ...(opts.bunArgs ?? []), opts.main ?? MAIN, "serve", "--port", opts.port ?? "0"], { cwd, stdout: "pipe", stderr: "pipe", env: { ...process.env, ...env } });
  const reader = (child.stdout as ReadableStream<Uint8Array>).getReader();
  const decoder = new TextDecoder();
  let seen = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) throw new Error(`the server ended before it listened: ${seen}${await new Response(child.stderr).text()}`);
    seen += decoder.decode(value);
    const m = seen.match(/serving at (http:\/\/127\.0\.0\.1:\d+)/);
    if (m) return { child, url: m[1] as string };
  }
}
export async function stopServer(s: Server) {
  s.child.kill();
  await s.child.exited;
  await Bun.sleep(1200);
}
export async function withServer<T>(cwd: string, env: Record<string, string>, body: (s: Server) => Promise<T>, opts = {}): Promise<T> {
  const s = await startServer(cwd, env, opts);
  try {
    return await body(s);
  } finally {
    await stopServer(s);
  }
}

export const tokenOf = async (url: string) => {
  const t = (await (await fetch(url)).text()).match(/name="werk-token" content="([0-9a-f]+)"/)?.[1];
  if (!t) throw new Error("the page carries no token");
  return t;
};
export const post = async (url: string, path: string, body: unknown) =>
  fetch(`${url}${path}`, { method: "POST", headers: { "content-type": "application/json", "x-werk-token": await tokenOf(url) }, body: JSON.stringify(body) });
export const projects = async (url: string) => (await (await fetch(`${url}/api/projects`)).json()) as { name: string; path?: string; state?: string }[];
export const mapOf = async (url: string, name: string) => ((await (await fetch(`${url}/p/${encodeURIComponent(name)}/api/map`)).json()) as { id: string; title: string }[]);
export const until = async <T>(read: () => Promise<T>, ok: (v: T) => boolean, ms = 10000): Promise<T> => {
  for (const end = Date.now() + ms; ; ) {
    const v = await read().catch(() => undefined as T);
    if (v !== undefined && ok(v)) return v;
    if (Date.now() > end) throw new Error("timed out");
    await Bun.sleep(100);
  }
};

import { chromium, type Page } from "@playwright/test";
import { withAppCopy } from "../tests/helpers/app-copy.ts";

export { withAppCopy };

/** A person's browser tab. */
export async function withTab<T>(url: string, body: (page: Page) => Promise<T>): Promise<T> {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(url);
    return await body(page);
  } finally {
    await browser.close();
  }
}

/** Adds a project folder through the folder dialog and gives the address of its pages. */
export async function addProject(url: string, home: { pick(p: string): void }, path: string, name: string) {
  home.pick(path);
  const r = await post(url, "/api/projects", {});
  if (r.status !== 200) throw new Error(`the project was not added: ${r.status} ${await r.text()}`);
  return `${url}/p/${encodeURIComponent(name)}/`;
}

/** The person types in the composer and sends. Fails while the page has no chat pane. */
export async function chatSend(page: Page, text: string) {
  const box = page.locator("textarea").first();
  await box.waitFor({ timeout: 3000 });
  await box.fill(text);
  await page.keyboard.press("Enter");
}


/** The chat message the page sends, with the token that the page carries. */
export const sendChat = (url: string, text = "hello") => post(url, "/api/chat/send", { text });

/** The id of the process that listens on the port of the server. */
export function listener(url: string): string {
  const port = new URL(url).port;
  return Bun.spawnSync(["lsof", "-ti", `tcp:${port}`, "-sTCP:LISTEN"]).stdout.toString().trim();
}

/** Edits the source of the app copy: the running server reloads it. */
export function editSource(app: string, file: string, from: string, to: string) {
  const path = join(app, file);
  const text = readFileSync(path, "utf8");
  if (!text.includes(from)) throw new Error(`binder error: '${from}' is not in ${file}`);
  writeFileSync(path, text.replace(from, to));
}
