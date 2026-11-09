import { afterEach, describe, expect, test } from "bun:test";
import { appendFileSync } from "node:fs";
import { noStore } from "../../test/no-store";
import { freshProject } from "../../test/project";
import { foldLog } from "../map/fold";
import { routes } from "../routes/router";
import { makeHandler } from "./handler";
import { type Live, startLive } from "./live";
import { TOKEN_HEADER } from "./trust";

const project = freshProject();
const open: (() => void)[] = [];
afterEach(() => {
  for (const close of open.splice(0)) close();
});

function start(): { base: string; live: Live } {
  const live = startLive(`${project.dir}/.werk`);
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    idleTimeout: 0,
    fetch: makeHandler(
      { project: "p", pid: 1, live, read: () => foldLog(""), store: noStore },
      routes,
    ),
  });
  open.push(() => {
    live.close();
    void server.stop(true);
  });
  return { base: `http://127.0.0.1:${server.port}`, live };
}

/** Reads events from a stream into a list of {kind, data}. */
function listen(res: Response) {
  const events: { kind: string; data: string }[] = [];
  const reader = res.body?.getReader() as ReadableStreamDefaultReader<Uint8Array>;
  const decoder = new TextDecoder();
  let buffer = "";
  void (async () => {
    for (;;) {
      const { value, done } = await reader.read().catch(() => ({ value: undefined, done: true }));
      if (done || !value) return;
      buffer += decoder.decode(value);
      let at = buffer.indexOf("\n\n");
      while (at >= 0) {
        const block = buffer.slice(0, at);
        buffer = buffer.slice(at + 2);
        at = buffer.indexOf("\n\n");
        const kind = /^event: (.*)$/m.exec(block)?.[1];
        const data = /^data: ?(.*)$/m.exec(block)?.[1];
        if (kind !== undefined) events.push({ kind, data: data ?? "" });
      }
    }
  })();
  return events;
}

async function until(probe: () => boolean, ms = 5000) {
  const end = Date.now() + ms;
  while (!probe()) {
    if (Date.now() > end) throw new Error("timed out");
    await Bun.sleep(20);
  }
}

describe("serve trust and live channel", () => {
  test("a request with Host evil.example is refused, a read included", async () => {
    const { base } = start();
    for (const path of ["/api/status", "/", "/api/live"]) {
      const res = await fetch(base + path, { headers: { host: "evil.example" } });
      expect(res.status).toBe(403);
    }
  });

  test("a write answers 403 without the token and 200 with the token from the page", async () => {
    const { base } = start();
    expect((await fetch(`${base}/api/test-write`, { method: "POST" })).status).toBe(403);
    const html = await (await fetch(`${base}/`)).text();
    const token = /<meta name="werk-token" content="([^"]+)"/.exec(html)?.[1] as string;
    const ok = await fetch(`${base}/api/test-write`, {
      method: "POST",
      headers: { [TOKEN_HEADER]: token },
    });
    expect(ok.status).toBe(200);
  });

  test("an unknown address answers 404", async () => {
    const { base } = start();
    expect((await fetch(`${base}/nope`)).status).toBe(404);
  });

  test("a write to the log sends each client one bare map-changed signal, and nothing else does", async () => {
    const { base } = start();
    const a = listen(await fetch(`${base}/api/live`));
    const b = listen(await fetch(`${base}/api/live`));
    await Bun.sleep(300);
    expect(a).toEqual([]);
    expect(b).toEqual([]);
    expect(project.run(["say", "what", "hello"]).code).toBe(0);
    await until(() => a.length >= 1 && b.length >= 1);
    await Bun.sleep(300);
    expect(a).toEqual([{ kind: "map-changed", data: "" }]);
    expect(b).toEqual([{ kind: "map-changed", data: "" }]);
  });
});

describe("board log signal", () => {
  test("a write to the board log sends each client one bare board-changed signal", async () => {
    const { base } = start();
    const events = listen(await fetch(`${base}/api/live`));
    await Bun.sleep(300);
    appendFileSync(
      `${project.dir}/.werk/board.jsonl`,
      `${JSON.stringify({ type: "ticket_planned", id: "t/1", title: "One" })}\n`,
    );
    await until(() => events.length > 0);
    expect(events).toEqual([{ kind: "board-changed", data: "" }]);
  });
});
