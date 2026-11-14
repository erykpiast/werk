// Helpers for the v0/21 tests: a scratch project, the checkout's own server, a scripted agent.
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const root = resolve(import.meta.dirname, "..");
const MAIN = join(root, "server/cli/main.ts");
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function fail(message: string): never {
  console.log(`FAIL: ${message}`);
  process.exit(1);
}
export function check(ok: boolean, message: string) {
  if (!ok) fail(message);
}

export type Event = { kind: string; data: string; json?: any };

export class Project {
  dir: string;
  fake: string;
  bin: string;
  proc?: ChildProcess;
  port = 0;
  logText = "";
  events: Event[] = [];
  token = "";
  private aborter?: AbortController;

  constructor() {
    const base = process.env.WERK_BASE;
    if (!base) fail("WERK_BASE is not set");
    const tmp = mkdtempSync(join(tmpdir(), "werk-chat-"));
    this.dir = join(tmp, "p");
    cpSync(base, this.dir, { recursive: true });
    this.fake = join(tmp, "fake");
    mkdirSync(this.fake);
    this.bin = join(tmp, "bin");
    mkdirSync(this.bin);
    const claude = join(this.bin, "claude");
    writeFileSync(claude, `#!/bin/sh\nexec bun "${join(root, ".werk-heldout/fake-claude.ts")}" "$@"\n`);
    chmodSync(claude, 0o755);
  }

  werk(...args: string[]): string {
    const r = spawnSync("bun", [MAIN, ...args], { cwd: this.dir, encoding: "utf8" });
    return `${r.stdout}${r.stderr}`;
  }

  flag(name: string, on = true) {
    const f = join(this.fake, name);
    if (on) writeFileSync(f, "");
    else if (existsSync(f)) spawnSync("rm", [f]);
  }

  launches(): string[][] {
    const f = join(this.fake, "launches.jsonl");
    return existsSync(f) ? readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
  }
  inputs(): { launch: number; line: any }[] {
    const f = join(this.fake, "inputs.jsonl");
    return existsSync(f) ? readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
  }
  userTexts(): { launch: number; text: string }[] {
    return this.inputs()
      .filter((i) => i.line.type === "user")
      .map((i) => ({ launch: i.launch, text: i.line.message.content as string }));
  }
  chatLog(): any[] {
    const f = join(this.dir, ".werk/chat/chat.jsonl");
    return existsSync(f) ? readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
  }
  mapLog(): string {
    return readFileSync(join(this.dir, ".werk/log.jsonl"), "utf8");
  }

  async start(flags: string[] = []) {
    const out = join(this.fake, `server-${Date.now()}.log`);
    const env = { ...process.env, FAKE_DIR: this.fake, PATH: `${this.bin}:${process.env.PATH}` };
    this.proc = spawn("bun", [MAIN, "serve", "--port", "0", ...flags], {
      cwd: this.dir,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    this.logText = "";
    this.proc.stdout?.on("data", (d) => (this.logText += d));
    this.proc.stderr?.on("data", (d) => (this.logText += d));
    void out;
    for (let i = 0; i < 150; i++) {
      const m = /serving on http:\/\/127\.0\.0\.1:(\d+)/.exec(this.logText);
      if (m) {
        this.port = Number(m[1]);
        break;
      }
      await sleep(100);
    }
    if (!this.port) fail(`server did not start: ${this.logText}`);
    const html = await (await fetch(`${this.url}/`)).text();
    this.token = /name="werk-token" content="([^"]+)"/.exec(html)?.[1] ?? "";
    check(this.token !== "", "no token in the page");
    this.events = [];
    this.aborter = new AbortController();
    void this.listen(this.aborter.signal);
    await sleep(200);
  }

  get url() {
    return `http://127.0.0.1:${this.port}`;
  }

  private async listen(signal: AbortSignal) {
    try {
      const res = await fetch(`${this.url}/api/live`, { signal });
      const reader = res.body!.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return;
        buf += dec.decode(value, { stream: true });
        let at = buf.indexOf("\n\n");
        while (at >= 0) {
          const frame = buf.slice(0, at);
          buf = buf.slice(at + 2);
          at = buf.indexOf("\n\n");
          const kind = /^event: (.*)$/m.exec(frame)?.[1];
          if (!kind) continue;
          const data = [...frame.matchAll(/^data: ?(.*)$/gm)].map((m) => m[1]).join("\n");
          let json: any;
          try {
            json = JSON.parse(data);
          } catch {}
          this.events.push({ kind, data, json });
        }
      }
    } catch {}
  }

  chatEvents(): Event[] {
    return this.events.filter((e) => e.kind.startsWith("chat-"));
  }

  async send(body: Record<string, unknown>, token: string | null = this.token) {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (token !== null) headers["x-werk-token"] = token;
    const res = await fetch(`${this.url}/api/chat/send`, { method: "POST", headers, body: JSON.stringify(body) });
    return { status: res.status, body: await res.text() };
  }

  async read(): Promise<any> {
    return (await fetch(`${this.url}/api/chat`)).json();
  }

  async until(what: string, test: () => boolean, ms = 15000) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (test()) return;
      await sleep(50);
    }
    fail(`timeout waiting for ${what}. events: ${JSON.stringify(this.chatEvents().map((e) => [e.kind, e.json?.turn]))}`);
  }

  turnEnded(turn: string) {
    return this.chatEvents().some((e) => e.kind === "chat-turn-end" && e.json.turn === turn);
  }

  async stop() {
    this.aborter?.abort();
    const p = this.proc;
    if (!p || p.exitCode !== null) return;
    p.kill("SIGTERM");
    for (let i = 0; i < 100 && p.exitCode === null; i++) await sleep(50);
    if (p.exitCode === null) p.kill("SIGKILL");
    this.proc = undefined;
    await sleep(200);
  }

  /** A card "retry" with a why, a status and one child, built with the command line. */
  addRetryCard() {
    this.werk("add", "retry", "--title", "Checkout retries", "--why", "A failed charge is tried again before the order fails.", "--parent", "what", "--status", "open", "--who", "you");
    this.werk("add", "retry-log", "--title", "Each try is logged", "--why", "Support sees every try.", "--parent", "retry", "--status", "open");
    this.werk("accept", "retry-log", "--actor", "you");
    this.werk("accept", "retry", "--actor", "you");
  }

  async cleanup() {
    await this.stop();
    spawnSync("rm", ["-rf", resolve(this.dir, "..")]);
  }
}
