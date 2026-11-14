import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const CHECKOUT = resolve(import.meta.dir, "..");
export const MAIN = join(CHECKOUT, "server/cli/main.ts");

export type Running = { child: ReturnType<typeof Bun.spawn>; url: string; port: number; dir: string; main: string };

/** A project folder (git repository, empty map) and, optionally, a private copy of the server source that the test may edit. */
export async function withServe<T>(opts: { copy?: boolean; hot?: boolean; port?: number }, body: (run: Running, app: string) => Promise<T>): Promise<T> {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "werk-held-proj-")));
  const app = realpathSync(mkdtempSync(join(tmpdir(), "werk-held-app-")));
  let child: ReturnType<typeof Bun.spawn> | undefined;
  try {
    Bun.spawnSync(["git", "init", "--quiet"], { cwd: dir });
    mkdirSync(join(dir, ".werk"));
    let main = MAIN;
    if (opts.copy) {
      for (const n of ["server", "package.json", "tsconfig.json"]) cpSync(join(CHECKOUT, n), join(app, n), { recursive: true });
      main = join(app, "server/cli/main.ts");
    }
    const r = await startServe(main, dir, opts.port ?? 0, opts.hot ? ["--hot"] : []);
    child = r.child;
    return await body(r, app);
  } finally {
    if (child) {
      child.kill("SIGKILL");
      await child.exited;
      // The server child follows its parent within a second; wait for it before the folders go.
      await Bun.sleep(900);
    }
    rmSync(dir, { recursive: true, force: true });
    rmSync(app, { recursive: true, force: true });
  }
}

export async function startServe(main: string, cwd: string, port: number, bunArgs: string[] = []): Promise<Running> {
  const child = Bun.spawn(["bun", ...bunArgs, main, "serve", "--port", String(port)], { cwd, stdout: "pipe", stderr: "inherit" });
  const reader = (child.stdout as ReadableStream<Uint8Array>).getReader();
  const decoder = new TextDecoder();
  let seen = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) throw new Error(`the server ended before it listened: ${seen}`);
    seen += decoder.decode(value);
    const m = seen.match(/serving at (http:\/\/127\.0\.0\.1:(\d+))/);
    if (m) return { child, url: m[1] as string, port: Number(m[2]), dir: cwd, main };
  }
}

export async function werkIn(dir: string, ...args: string[]) {
  const c = Bun.spawn(["bun", MAIN, ...args], { cwd: dir, stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(c.stdout).text(), new Response(c.stderr).text(), c.exited]);
  return { out, err, code };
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

export async function freePort(): Promise<number> {
  const s = Bun.serve({ port: 0, fetch: () => new Response("") });
  const p = s.port as number;
  await s.stop(true);
  return p;
}

/** Raw request with an exact Host header (fetch may not let a test set it). */
export async function rawPost(port: number, host: string, path: string, headers: Record<string, string>, body: string): Promise<number> {
  const lines = [`POST ${path} HTTP/1.1`, `Host: ${host}`, "Connection: close", `Content-Length: ${Buffer.byteLength(body)}`, "Content-Type: application/json", ...Object.entries(headers).map(([k, v]) => `${k}: ${v}`), "", body];
  let text = "";
  await new Promise<void>((resolveDone, reject) => {
    Bun.connect({
      hostname: "127.0.0.1",
      port,
      socket: {
        open(s) { s.write(lines.join("\r\n")); },
        data(_s, d) { text += d.toString(); },
        close() { resolveDone(); },
        error(_s, e) { reject(e); },
      },
    }).catch(reject);
  });
  return Number(text.match(/^HTTP\/1\.1 (\d+)/)?.[1]);
}

/** The step needs a chat pane; the product has no chat route or element yet. */
export async function chatExists(r: Running): Promise<boolean> {
  const page = await (await fetch(r.url)).text();
  return /chat/i.test(page.replace(/<meta[^>]*>/g, ""));
}
