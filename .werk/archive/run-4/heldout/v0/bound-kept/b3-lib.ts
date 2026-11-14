import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { chromium, type Page } from "@playwright/test";
import { withAppCopy } from "../tests/helpers/app-copy.ts";
import { withHome, type Home } from "../tests/helpers/home.ts";

export { withAppCopy, withHome };
export type { Home };
export const CHECKOUT = resolve(import.meta.dir, "..");
export const MAIN = join(CHECKOUT, "server/cli/main.ts");
export const FAKE_BIN = join(CHECKOUT, "tests/fake-agent/bin");
export const both = (r: { out: string; err: string }) => `${r.out}${r.err}`;

export async function sh(cwd: string, main: string, args: string[], env: Record<string, string> = {}) {
  const child = Bun.spawn(["bun", main, ...args], { cwd, stdout: "pipe", stderr: "pipe", env: { ...process.env, ...env } });
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  return { out, err, code };
}
export const werk = (cwd: string, ...args: string[]) => sh(cwd, MAIN, args);
export const ok = async (dir: string, ...args: string[]) => {
  const r = await werk(dir, ...args);
  if (r.code !== 0) throw new Error(`werk ${args.join(" ")} failed: exit ${r.code}: ${both(r).trim()}`);
  return r;
};

/** A scratch folder, removed after the body. */
export async function scratch<T>(body: (dir: string) => Promise<T>): Promise<T> {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "werk-b2-")));
  try {
    return await body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
/** A project folder with a git repository and an empty map folder. */
export async function withMap<T>(body: (dir: string) => Promise<T>): Promise<T> {
  return scratch(async (root) => {
    const dir = join(root, "p");
    mkdirSync(join(dir, ".werk"), { recursive: true });
    Bun.spawnSync(["git", "init", "--quiet"], { cwd: dir });
    return body(dir);
  });
}
/** Adds a card with the given id and title, optionally under a parent and with a body. */
export const card = (dir: string, id: string, title: string, ...extra: string[]) => ok(dir, "add", id, "--title", title, ...extra);
/** A card with one option and one kill criterion, accepted and decided. */
export async function decided(dir: string, id: string, title: string, body: string, option = "Charge per seat", ...extra: string[]) {
  await ok(dir, "add", id, "--title", title, "--body", body, ...extra);
  await ok(dir, "edit", id, "--who", "you");
  await ok(dir, "edit", id, "--no-basis", "it is a root requirement");
  await ok(dir, "add", `${id}:opt0`, "--kind", "option", "--title", option);
  await ok(dir, "link", `${id}:opt0`, id, "--type", "alternative_to");
  await ok(dir, "kill", id, "--form", "revisit");
  await ok(dir, "accept", id, "--actor", "you");
  await ok(dir, "status", id, "decided");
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
export async function withServer<T>(cwd: string, env: Record<string, string>, body: (s: Server) => Promise<T>, main = MAIN): Promise<T> {
  const s = await startServer(cwd, env, main);
  try {
    return await body(s);
  } finally {
    s.child.kill();
    await s.child.exited;
    await Bun.sleep(1200);
  }
}
export const tokenOf = async (url: string) => {
  const t = (await (await fetch(url)).text()).match(/name="werk-token" content="([0-9a-f]+)"/)?.[1];
  if (!t) throw new Error("the page carries no token");
  return t;
};
export const until = async <T>(read: () => Promise<T>, done: (v: T) => boolean, ms = 10000): Promise<T> => {
  for (const end = Date.now() + ms; ; ) {
    const v = await read().catch(() => undefined as T);
    if (v !== undefined && done(v)) return v;
    if (Date.now() > end) throw new Error("timed out");
    await Bun.sleep(100);
  }
};
/** The person adds the project folder through the folder dialog and gets the address of its pages. */
export async function addProject(url: string, home: Home, path: string, name: string) {
  home.pick(path);
  const r = await fetch(`${url}/api/projects`, { method: "POST", headers: { "content-type": "application/json", "x-werk-token": await tokenOf(url) }, body: "{}" });
  if (r.status !== 200) throw new Error(`the project was not added: ${r.status} ${await r.text()}`);
  return `${url}/p/${encodeURIComponent(name)}/`;
}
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
/** The person types in the composer and sends. */
export async function chatSend(page: Page, text: string) {
  const box = page.locator("textarea").first();
  await box.waitFor({ timeout: 3000 });
  await box.fill(text);
  await page.keyboard.press("Enter");
}

/** A fake agent script with one reply per role, and the environment that puts the fake first on PATH. */
export function fakeAgent(dir: string, roles: Record<string, object>) {
  const script = join(dir, "fake-script.json");
  writeFileSync(script, JSON.stringify({ roles }));
  const env = { PATH: `${FAKE_BIN}${delimiter}${process.env.PATH ?? ""}`, WERK_FAKE_SCRIPT: script };
  const launches = (): { role: string; args: string[]; path?: string }[] =>
    existsSync(`${script}.launches.jsonl`) ? readFileSync(`${script}.launches.jsonl`, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
  return { script, env, launches };
}
export const exe = (path: string) => chmodSync(path, 0o755);
