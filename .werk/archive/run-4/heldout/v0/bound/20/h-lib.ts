import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "@playwright/test";
import { logLines, logPath, werk, withMap } from "./bind-lib.ts";

export { logLines, logPath, werk, withMap };
export const CHECKOUT = resolve(import.meta.dir, "..");
export const both = (r: { out: string; err: string }) => `${r.out}${r.err}`;

/** The agent proposes the card and the person accepts it. */
export async function realCard(dir: string, id: string, title: string, ...extra: string[]) {
  const add = await werk(dir, "add", id, "--title", title, ...extra);
  if (add.code !== 0) throw new Error(`add ${id} failed: ${both(add)}`);
  const acc = await werk(dir, "accept", id, "--actor", "you");
  if (acc.code !== 0) throw new Error(`the person cannot accept '${id}': exit ${acc.code}: ${both(acc).trim()}`);
}
export const ghost = async (dir: string, id: string, title: string, ...extra: string[]) => {
  const r = await werk(dir, "add", id, "--title", title, ...extra);
  if (r.code !== 0) throw new Error(`add ${id} failed: ${both(r)}`);
};
export const accept = (dir: string, id: string) => werk(dir, "accept", id, "--actor", "you");

export type Running = { child: ReturnType<typeof Bun.spawn>; url: string; port: number; dir: string; main: string; pid: number };

/** A project folder, a private per-user folder, and optionally a private copy of the source that the test may edit. */
export async function withServe<T>(opts: { copy?: boolean; hot?: boolean }, body: (run: Running, app: string) => Promise<T>): Promise<T> {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "werk-h-proj-")));
  const app = realpathSync(mkdtempSync(join(tmpdir(), "werk-h-app-")));
  const home = realpathSync(mkdtempSync(join(tmpdir(), "werk-h-home-")));
  let child: ReturnType<typeof Bun.spawn> | undefined;
  try {
    Bun.spawnSync(["git", "init", "--quiet"], { cwd: dir });
    mkdirSync(join(dir, ".werk"));
    let main = join(CHECKOUT, "server/cli/main.ts");
    if (opts.copy) {
      for (const n of ["server", "client", "package.json", "tsconfig.json"]) cpSync(join(CHECKOUT, n), join(app, n), { recursive: true });
      mkdirSync(join(app, "node_modules"));
      Bun.spawnSync(["sh", "-c", `for e in "${CHECKOUT}"/node_modules/* "${CHECKOUT}"/node_modules/.[!.]*; do ln -s "$e" "${app}/node_modules/$(basename "$e")" 2>/dev/null; done`]);
      main = join(app, "server/cli/main.ts");
    }
    const env = { ...process.env, WERK_HOME: home, WERK_DEV: "" } as Record<string, string>;
    child = Bun.spawn(["bun", ...(opts.hot ? ["--hot"] : []), main, "serve", "--port", "0"], { cwd: dir, env, stdout: "pipe", stderr: "pipe" });
    const reader = (child.stdout as ReadableStream<Uint8Array>).getReader();
    const decoder = new TextDecoder();
    let seen = "";
    let run: Running | undefined;
    while (!run) {
      const { value, done } = await reader.read();
      if (done) throw new Error(`the server ended before it listened: ${seen} ${await new Response(child.stderr as ReadableStream).text()}`);
      seen += decoder.decode(value);
      const m = seen.match(/serving at (http:\/\/127\.0\.0\.1:(\d+))/);
      if (m) run = { child, url: m[1] as string, port: Number(m[2]), dir, main, pid: child.pid };
    }
    return await body(run, app);
  } finally {
    if (child) {
      child.kill("SIGKILL");
      await child.exited;
      await Bun.sleep(900);
    }
    for (const d of [dir, app, home]) rmSync(d, { recursive: true, force: true });
  }
}

export const tokenOf = (html: string) => html.match(/name="werk-token" content="([0-9a-f]+)"/)?.[1] as string;

export async function until<T>(read: () => Promise<T>, done: (v: T) => boolean, ms = 10000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await read().catch(() => undefined as T);
    if (v !== undefined && done(v)) return v;
    if (Date.now() > end) throw new Error("timed out");
    await Bun.sleep(100);
  }
}

export function editFile(path: string, from: string, to: string) {
  const text = readFileSync(path, "utf8");
  if (!text.includes(from)) throw new Error(`binder: ${from} not found in ${path}`);
  writeFileSync(path, text.replace(from, to));
}

/** Raw request with an exact Host header. */
export async function rawPost(port: number, host: string, path: string, headers: Record<string, string>, body: string): Promise<number> {
  const lines = [`POST ${path} HTTP/1.1`, `Host: ${host}`, "Connection: close", `Content-Length: ${Buffer.byteLength(body)}`, "Content-Type: application/json", ...Object.entries(headers).map(([k, v]) => `${k}: ${v}`), "", body];
  let text = "";
  await new Promise<void>((done, reject) => {
    Bun.connect({
      hostname: "127.0.0.1",
      port,
      socket: {
        open(s) { s.write(lines.join("\r\n")); },
        data(_s, d) { text += d.toString(); },
        close() { done(); },
        error(_s, e) { reject(e); },
      },
    }).catch(reject);
  });
  return Number(text.match(/^HTTP\/1\.1 (\d+)/)?.[1]);
}

/** The page a person sees must carry a chat pane with a composer. */
export function chatPane(html: string): boolean {
  return /<textarea|data-chat|id="chat"/.test(html);
}

export async function inBrowser<T>(body: (page: import("@playwright/test").Page) => Promise<T>): Promise<T> {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(4000);
    return await body(page);
  } finally {
    await browser.close();
  }
}

/** The person adds the project folder to the running server, the way the page does, with the page's token. */
export async function addProject(run: Running) {
  const token = tokenOf(await (await fetch(run.url)).text());
  const r = await fetch(`${run.url}/api/projects`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-werk-token": token },
    body: JSON.stringify({ path: run.dir }),
  });
  if (!r.ok) throw new Error(`the project was not added: ${r.status} ${await r.text()}`);
  return (await r.json()) as { name?: string };
}
