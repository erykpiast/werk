// Helpers of the r-* bound tests: the command line in a scratch project, and a running server with a browser tab.
import { chromium, type Page } from "@playwright/test";
import { connect } from "node:net";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { withAppCopy } from "../tests/helpers/app-copy.ts";
import { withHome } from "../tests/helpers/home.ts";

export { withAppCopy, withHome };
export const CHECKOUT = resolve(import.meta.dir, "..");
export const MAIN = join(CHECKOUT, "server/cli/main.ts");

export type Run = { out: string; err: string; code: number };
export const both = (r: Run) => `${r.out}${r.err}`;

export async function sh(cwd: string, main: string, args: string[], env: Record<string, string> = {}): Promise<Run> {
  const child = Bun.spawn(["bun", main, ...args], { cwd, stdout: "pipe", stderr: "pipe", env: { ...process.env, ...env } });
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  return { out, err, code };
}
export const werk = (cwd: string, ...args: string[]) => sh(cwd, MAIN, args);

/** Runs a werk command that must exit 0. */
export async function ok(cwd: string, ...args: string[]): Promise<Run> {
  const r = await werk(cwd, ...args);
  if (r.code !== 0) throw new Error(`werk ${args.join(" ")} exited ${r.code}: ${both(r).trim()}`);
  return r;
}

/** A project folder with a git repository and an empty map folder; gone after the body. */
export async function withProject<T>(body: (dir: string) => Promise<T>, name = "p"): Promise<T> {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "werk-r-")));
  const dir = join(root, name);
  try {
    mkdirSync(join(dir, ".werk"), { recursive: true });
    Bun.spawnSync(["git", "init", "--quiet"], { cwd: dir });
    return await body(dir);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/** A real card: proposed, then accepted by the person. */
export async function realCard(dir: string, id: string, title: string, ...extra: string[]) {
  await ok(dir, "add", id, "--title", title, ...extra);
  await ok(dir, "accept", id, "--actor", "you");
}

/** A decided card that stands on nothing but waivers. Its parent is the top card, so it can be a basis for a card elsewhere. */
export async function decidedCard(dir: string, id: string, title: string, ...extra: string[]) {
  await realCard(dir, id, title, ...extra);
  await ok(dir, "edit", id, "--who", "you");
  await ok(dir, "edit", id, "--no-basis", "a root of the test map");
  await ok(dir, "edit", id, "--unchallenged", "nothing was weighed");
  await ok(dir, "kill", id, "--form", "revisit");
  await ok(dir, "status", id, "decided");
}

/** A real option of a card, linked as the choice that was weighed against it. */
export async function optionFor(dir: string, id: string) {
  await ok(dir, "add", `${id}-opt`, "--kind", "option", "--title", "The other choice", "--why", "it was rejected");
  await ok(dir, "link", `${id}-opt`, id, "--type", "alternative_to");
  await ok(dir, "accept", `${id}-opt`, "--actor", "you");
}

export type Server = { child: ReturnType<typeof Bun.spawn>; url: string };

export async function startServer(cwd: string, env: Record<string, string>, main = MAIN): Promise<Server> {
  const child = Bun.spawn(["bun", main, "serve", "--port", "0"], { cwd, stdout: "pipe", stderr: "pipe", env: { ...process.env, ...env } });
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

/** A person starts werk serve on a project and adds the project to it. Gives the server address and the project's page address. */
export async function withServer<T>(dir: string, body: (url: string, page: string, home: { dir: string }) => Promise<T>, opts: { main?: string } = {}): Promise<T> {
  return withHome(async (home) => {
    const s = await startServer(dir, home.env, opts.main);
    try {
      home.pick(dir);
      const added = await post(s.url, "/api/projects", { path: dir });
      if (added.status !== 200) throw new Error(`the project was not added: ${added.status} ${await added.text()}`);
      const name = dir.split("/").pop() as string;
      return await body(s.url, `${s.url}/p/${encodeURIComponent(name)}/`, home);
    } finally {
      await stopServer(s);
    }
  });
}

export const tokenOf = async (url: string) => {
  const t = (await (await fetch(url)).text()).match(/name="werk-token" content="([0-9a-f]+)"/)?.[1];
  if (!t) throw new Error("the page carries no token");
  return t;
};
export const post = async (url: string, path: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(`${url}${path}`, { method: "POST", headers: { "content-type": "application/json", "x-werk-token": await tokenOf(url), ...headers }, body: JSON.stringify(body) });

/** A POST with a chosen Host header, over a raw socket, because fetch may not send a Host of the caller's choice. */
export function rawPost(url: string, path: string, host: string, headers: Record<string, string>, body: string): Promise<number> {
  const { port } = new URL(url);
  return new Promise((resolveStatus, reject) => {
    const socket = connect(Number(port), "127.0.0.1", () => {
      const lines = [`POST ${path} HTTP/1.1`, `Host: ${host}`, "Content-Type: application/json", `Content-Length: ${Buffer.byteLength(body)}`, "Connection: close"];
      for (const [k, v] of Object.entries(headers)) lines.push(`${k}: ${v}`);
      socket.write(`${lines.join("\r\n")}\r\n\r\n${body}`);
    });
    let data = "";
    socket.on("data", (c) => {
      data += c.toString();
    });
    socket.on("close", () => {
      const m = data.match(/^HTTP\/1\.1 (\d+)/);
      if (m) resolveStatus(Number(m[1]));
      else reject(new Error(`no answer: ${data}`));
    });
    socket.on("error", reject);
  });
}

export const until = async <T>(read: () => Promise<T>, ok: (v: T) => boolean, ms = 10000): Promise<T> => {
  for (const end = Date.now() + ms; ; ) {
    const v = await read().catch(() => undefined as T);
    if (v !== undefined && ok(v)) return v;
    if (Date.now() > end) throw new Error("timed out");
    await Bun.sleep(100);
  }
};

/** A person's browser tab on an address. */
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

/** The person types in the chat composer and sends. Fails while the page has no composer. */
export async function chatSend(page: Page, text: string) {
  const box = page.locator("textarea").first();
  await box.waitFor({ timeout: 3000 }).catch(() => {
    throw new Error("the page has no chat composer (no textarea)");
  });
  await box.fill(text);
  await page.keyboard.press("Enter");
}

/** The person opens a card from the project's home page. Fails while the home page shows no such card. */
export async function openCard(page: Page, text: string) {
  const entry = page.getByText(text, { exact: false }).first();
  await entry.waitFor({ timeout: 3000 }).catch(() => {
    throw new Error(`the project's home page shows no card with '${text}'`);
  });
  await entry.click();
}
