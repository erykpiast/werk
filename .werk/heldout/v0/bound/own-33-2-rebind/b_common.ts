// Shared helpers of the held-out tests that start with b: a work copy of the base project is the current
// folder, WERK_ROOT is this checkout. Nothing here reads a werk from the program search list.
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

export const root = process.env.WERK_ROOT as string;
export const work = process.cwd();
export const main = `${root}/server/cli/main.ts`;
export const fakeBin = `${root}/test/fake-bin`;
export const T = 15000;

export function check(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`FAIL: ${msg}`);
}

export function scratch(prefix = "werk-b-"): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

/** The environment of a run: the fake agent first on the search list, the script named. */
export function fakeEnv(script: string, extra: Record<string, string> = {}): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;
  env.PATH = [fakeBin, ...(process.env.PATH ?? "").split(delimiter)].join(delimiter);
  env.WERK_AGENT_SCRIPT = script;
  return { ...env, ...extra };
}

export function writeScript(path: string, roles: unknown): void {
  writeFileSync(path, JSON.stringify({ roles }));
}

export type Rec = Record<string, any>;
export function records(script: string): Rec[] {
  const p = `${script}.launches.jsonl`;
  return existsSync(p)
    ? readFileSync(p, "utf8")
        .split("\n")
        .filter((l) => l.trim() !== "")
        .map((l) => JSON.parse(l) as Rec)
    : [];
}

export function werkRun(env: Record<string, string> | undefined, cwd: string, ...args: string[]) {
  const r = Bun.spawnSync([process.execPath, main, ...args], { cwd, env });
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
}

export async function until(done: () => boolean | Promise<boolean>, what: string, ms = T): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await done()) return;
    await Bun.sleep(50);
  }
  throw new Error(`FAIL: timed out waiting for ${what}`);
}

export async function freePort(): Promise<number> {
  const s = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  const p = s.port;
  s.stop(true);
  return p;
}

export type Server = { port: number; base: string; proc: ReturnType<typeof Bun.spawn>; stop: () => Promise<void> };

/** Starts this checkout's server in dev mode in the current folder. */
export async function startServer(env: Record<string, string>, extra: string[] = [], cwd = work): Promise<Server> {
  const port = await freePort();
  const proc = Bun.spawn([process.execPath, main, "serve", "--dev", "--port", String(port), ...extra], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
    env,
  });
  for (let i = 0; i < 150; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/api/status`)).ok) break;
    } catch {}
    await Bun.sleep(100);
    if (i === 149) throw new Error("the server did not start");
  }
  return {
    port,
    base: `http://127.0.0.1:${port}`,
    proc,
    async stop() {
      proc.kill("SIGTERM");
      await Promise.race([proc.exited, Bun.sleep(5000)]);
      try {
        proc.kill("SIGKILL");
      } catch {}
    },
  };
}

/** The token a page gets: it sits in a meta tag of the served page. */
export async function tokenOf(base: string): Promise<string> {
  const html = await (await fetch(`${base}/v/map/what`)).text();
  const m = /<meta name="werk-token" content="([^"]+)"/.exec(html);
  if (!m) throw new Error("the page holds no token");
  return m[1] as string;
}

export async function post(base: string, token: string | undefined, path: string, body: unknown): Promise<Response> {
  return fetch(`${base}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { "x-werk-token": token } : {}) },
    body: JSON.stringify(body),
  });
}

export type LiveEvent = { kind: string; data: any; raw: string };
/** Reads the live channel of a server. */
export function liveEvents(base: string): { events: LiveEvent[]; close: () => void; ready: Promise<void> } {
  const events: LiveEvent[] = [];
  const ctl = new AbortController();
  const ready = (async () => {
    const res = await fetch(`${base}/api/live`, { signal: ctl.signal });
    void (async () => {
      const decoder = new TextDecoder();
      let buf = "";
      try {
        for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
          buf += decoder.decode(chunk, { stream: true });
          let at = buf.indexOf("\n\n");
          while (at >= 0) {
            const frame = buf.slice(0, at);
            buf = buf.slice(at + 2);
            at = buf.indexOf("\n\n");
            const kind = /^event: (.*)$/m.exec(frame)?.[1];
            if (!kind) continue;
            const raw = [...frame.matchAll(/^data: ?(.*)$/gm)].map((m) => m[1]).join("\n");
            let data: any = raw;
            try {
              data = JSON.parse(raw);
            } catch {}
            events.push({ kind, data, raw });
          }
        }
      } catch {}
    })();
  })();
  return { events, close: () => ctl.abort(), ready };
}

export async function run(fn: () => Promise<void>, cleanup: () => Promise<void> | void = () => {}): Promise<never> {
  let failure: unknown;
  try {
    await fn();
  } catch (e) {
    failure = e;
  }
  try {
    await cleanup();
  } catch {}
  if (failure) {
    console.log(String((failure as Error).stack ?? failure));
    process.exit(1);
  }
  console.log("ok");
  process.exit(0);
}
