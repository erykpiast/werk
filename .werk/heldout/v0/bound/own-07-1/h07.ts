// Steps of v0/07: a real `werk serve` of this checkout on a copy of the base project, with the checkout's fake agent as `claude`.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

const scenario = process.argv[2] as string;
const root = process.env.WERK_CODE ?? join(import.meta.dir, "..");
const cli = join(root, "core/program/src/cli.ts");
const fakeClaude = join(root, "testing/fake-agent/bin/claude");
const work = process.cwd();
const dir = (await import("node:fs")).mkdtempSync(join(tmpdir(), "werk-h07-"));
const script = join(dir, "script.json");
mkdirSync(join(dir, "bin"));
writeFileSync(join(dir, "bin/claude"), `#!/bin/sh\nexec "${process.execPath}" "${fakeClaude}" "$@"\n`, { mode: 0o755 });

const env: Record<string, string> = {};
for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;
env.PATH = [join(dir, "bin"), ...(process.env.PATH ?? "").split(delimiter)].join(delimiter);
env.WERK_FAKE_SCRIPT = script;

const check = (c: unknown, m: string) => {
  if (!c) throw new Error(`FAIL: ${m}`);
};
type Rec = Record<string, any>;
const records = (): Rec[] =>
  existsSync(`${script}.launches.jsonl`)
    ? readFileSync(`${script}.launches.jsonl`, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l))
    : [];
const launches = () => records().filter((r) => r.kind === "launch");
const messages = () => records().filter((r) => r.kind === "message");
const until = async (f: () => boolean | Promise<boolean>, what: string, ms = 20000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await f()) return;
    await Bun.sleep(50);
  }
  throw new Error(`FAIL: timed out waiting for ${what}`);
};

const init = (id: string) => ({ event: { type: "system", subtype: "init", session_id: id } });
const result = () => ({ event: { type: "result", subtype: "success", is_error: false, total_cost_usd: 0.25, duration_ms: 1500 } });
const stream = (event: unknown) => ({ event: { type: "stream_event", event } });
const assistant = (id: string, c: unknown) => ({ event: { type: "assistant", message: { id, content: [c] } } });
const say = (sid: string, id: string, text: string) => [init(sid), assistant(id, { type: "text", text }), result()];
const play = (...replies: unknown[][]) => writeFileSync(script, JSON.stringify({ roles: { chat: { replies } } }));

type Server = { base: string; token: string; stop: () => Promise<void>; proc: ReturnType<typeof Bun.spawn> };
const running: Server[] = [];
async function serve(flags: string[] = []): Promise<Server> {
  const proc = Bun.spawn([process.execPath, cli, "serve", "--idle-exit-ms=300000", ...flags], { cwd: work, env, stdout: "pipe", stderr: "pipe" });
  const reader = (proc.stdout as ReadableStream<Uint8Array>).getReader();
  let out = "";
  let base = "";
  const dec = new TextDecoder();
  const end = Date.now() + 30000;
  while (!base && Date.now() < end) {
    const { value, done } = await reader.read();
    if (done) break;
    out += dec.decode(value);
    base = /serving .* at (http:\/\/\S+)/.exec(out)?.[1] ?? "";
  }
  check(base, `serve did not report an address: ${out}`);
  void (async () => {
    try {
      while (!(await reader.read()).done);
    } catch {}
  })();
  const html = await (await fetch(`${base}/`)).text();
  const token = /name="werk-token" content="([^"]+)"/.exec(html)?.[1] ?? "";
  check(token, "no token in the page");
  const s: Server = {
    base, token, proc,
    async stop() {
      proc.kill("SIGTERM");
      await Promise.race([proc.exited, Bun.sleep(8000)]);
      try { proc.kill("SIGKILL"); } catch {}
      await Bun.sleep(100);
    },
  };
  running.push(s);
  return s;
}
const call = (s: Server, op: string, body: unknown, token = true) =>
  fetch(`${s.base}/api/${op}`, { method: "POST", headers: { "content-type": "application/json", ...(token ? { "x-werk-token": s.token } : {}) }, body: JSON.stringify(body) });
const send = async (s: Server, message: string, card?: string) => {
  const r = await call(s, "chat.send", { message, ...(card ? { card } : {}) });
  check(r.status === 200, `chat.send ${r.status} ${await r.text()}`);
};
const readChat = async (s: Server, conversation = "chat") =>
  ((await (await call(s, "chat.read", { conversation }, false)).json()) as { result: { messages: Rec[] } }).result.messages;
function watch(s: Server) {
  const events: Rec[] = [];
  const ctl = new AbortController();
  const ready = (async () => {
    const res = await fetch(`${s.base}/api/events`, { signal: ctl.signal });
    const dec = new TextDecoder();
    let buf = "";
    void (async () => {
      try {
        for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
          buf += dec.decode(chunk, { stream: true });
          for (let at = buf.indexOf("\n\n"); at >= 0; at = buf.indexOf("\n\n")) {
            const frame = buf.slice(0, at);
            buf = buf.slice(at + 2);
            if (/^event: chat$/m.test(frame)) events.push(JSON.parse(/^data: (.*)$/m.exec(frame)?.[1] ?? "null"));
          }
        }
      } catch {}
    })();
  })();
  return { events, ready, close: () => ctl.abort() };
}
const chatDir = `${work}/.werk/chat`;
const logLines = (): Rec[] =>
  existsSync(`${chatDir}/chat.jsonl`) ? readFileSync(`${chatDir}/chat.jsonl`, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
const turnEnds = (w: { events: Rec[] }) => w.events.filter((e) => e.type === "chat.turn_end").length;

let failure: unknown;
try {
  if (scenario === "07.1") {
    play([
      init("s1"),
      stream({ type: "message_start", message: { id: "m1" } }),
      stream({ type: "content_block_start", index: 0, content_block: { type: "text" } }),
      stream({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Thr" } }),
      stream({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "ee tries" } }),
      stream({ type: "message_delta", usage: { output_tokens: 7 } }),
      assistant("m1", { type: "text", text: "Three tries" }),
      assistant("m2", { type: "tool_use", id: "t1", name: "Bash", input: { command: "ls" } }),
      { event: { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: "a.txt" }] } } },
      result(),
    ]);
    const s = await serve();
    const w = watch(s);
    await w.ready;
    await Bun.sleep(200);
    await send(s, "Make it three tries", "what");
    await until(() => turnEnds(w) === 1, "the turn end");
    const ev = w.events;
    const tokens = ev.filter((e) => e.type === "chat.token");
    check(tokens.length > 0 && tokens.every((t) => t.conversation === "chat"), `no streamed tokens for chat: ${JSON.stringify(ev)}`);
    const st = ev.find((e) => e.type === "chat.status");
    check(st && typeof st.state === "string" && typeof st.seconds === "number" && typeof st.tokens === "number", `no status: ${JSON.stringify(st)}`);
    const blk = ev.find((e) => e.type === "chat.block" && e.id === tokens[0].id);
    check(blk, `no finished block with the id of the tokens: ${JSON.stringify(ev)}`);
    const end = ev.find((e) => e.type === "chat.turn_end");
    check(typeof end.durationMs === "number" && typeof end.costUsd === "number", `turn end lacks duration or cost: ${JSON.stringify(end)}`);
    await until(async () => (await readChat(s)).length >= 4, "the chat log");
    const msgs = await readChat(s);
    const spoken = msgs.filter((m) => m.kind === "spoken");
    check(spoken[0]?.speaker === "person" && spoken[0]?.text === "Make it three tries", `first spoken line: ${JSON.stringify(spoken)}`);
    check(spoken[1]?.speaker === "agent" && spoken[1]?.text === "Three tries", `finished reply: ${JSON.stringify(spoken)}`);
    check(msgs.some((m) => m.kind === "tool_call"), "no tool_call line");
    check(msgs.some((m) => m.kind === "tool_result"), "no tool_result line");
    const raw = readFileSync(`${chatDir}/chat.jsonl`, "utf8");
    const kinds = logLines().map((l) => l.kind);
    check(kinds.every((k) => ["spoken", "tool_call", "tool_result", "tooling"].includes(k)), `unexpected kinds ${kinds}`);
    check(!raw.includes("chat.token") && !logLines().some((l) => l.text === "Thr" || l.text === "ee tries"), "the log holds a streamed token");
    w.close();
  } else if (scenario === "07.2") {
    play(say("s1", "m1", "one"), say("s1", "m2", "two"), say("s2", "m3", "three"));
    let s = await serve();
    await send(s, "first");
    await until(() => existsSync(`${chatDir}/chat.session`) && logLines().length >= 2, "the first reply");
    await s.stop();
    s = await serve();
    await send(s, "second");
    await until(() => launches().length === 2 && logLines().length >= 4, "the second launch and its lines");
    check(!launches()[0].args.includes("--resume"), "the first launch resumed");
    check(launches()[1].args.join(" ").includes("--resume s1"), `the second launch did not resume s1: ${launches()[1].args}`);
    check(logLines().slice(2).every((l) => l.session === "s1"), `new lines not in s1: ${JSON.stringify(logLines())}`);
    await s.stop();
    s = await serve(["--fresh"]);
    await send(s, "third");
    await until(() => launches().length === 3 && logLines().length >= 6, "the third launch and its lines");
    check(!launches()[2].args.includes("--resume"), "the fresh start resumed");
    const fresh = logLines().slice(4);
    check(fresh.every((l) => l.session === "s2" && l.session !== "s1"), `new lines not in a new session: ${JSON.stringify(fresh)}`);
  } else if (scenario === "07.3") {
    play(
      say("s1", "m1", "one"),
      [{ stderr: "No conversation found with session ID: s1" }, { crash: 1 }],
      say("s9", "m3", "fresh reply"),
    );
    let s = await serve();
    await send(s, "first");
    await until(() => existsSync(`${chatDir}/chat.session`) && logLines().length >= 2, "the first reply");
    check(readFileSync(`${chatDir}/chat.session`, "utf8").trim() === "s1", "no stored s1");
    await s.stop();
    s = await serve();
    const w = watch(s);
    await w.ready;
    await Bun.sleep(200);
    await send(s, "Check the plan");
    await until(() => launches().length === 2 && launches().length === 3 || launches().length === 3, "a third launch (a new session)");
    await until(() => turnEnds(w) >= 1, "the reply of the new session");
    check(launches()[1].args.join(" ").includes("--resume s1"), "the second launch did not resume s1");
    check(!launches()[2].args.includes("--resume"), "the third launch resumed");
    const sent = messages().map((m) => m.text);
    check(sent.slice(-2).every((t) => String(t).includes("Check the plan")), `message not sent again: ${JSON.stringify(sent)}`);
    await until(() => existsSync(`${chatDir}/chat.session`) && readFileSync(`${chatDir}/chat.session`, "utf8").trim() === "s9", "the stored session to be the new one");
    const t = w.events.filter((e) => e.type === "chat.token" || (e.type === "chat.block" && e.text === "fresh reply"));
    check(t.length > 0, `the reply of the new session did not stream back: ${JSON.stringify(w.events)}`);
    w.close();
  } else if (scenario === "07.4") {
    play(say("s1", "m1", "one"), [{ stderr: "Not logged in" }, { crash: 1 }], say("s1", "m3", "three"));
    let s = await serve();
    await send(s, "first");
    await until(() => existsSync(`${chatDir}/chat.session`) && logLines().length >= 2, "the first reply");
    await s.stop();
    s = await serve();
    const w = watch(s);
    await w.ready;
    await Bun.sleep(200);
    await send(s, "Check the plan");
    await until(() => turnEnds(w) >= 1, "the failed turn end");
    await Bun.sleep(500);
    check(readFileSync(`${chatDir}/chat.session`, "utf8").trim() === "s1", "the stored session changed or went");
    check(launches().length === 2, `an agent started again: ${launches().length} launches`);
    w.close();
    await s.stop();
    s = await serve();
    await send(s, "again");
    await until(() => launches().length === 3, "the third launch");
    check(launches()[2].args.join(" ").includes("--resume s1"), `a restart did not resume s1: ${launches()[2].args}`);
  } else if (scenario === "07.5") {
    play(say("s1", "m1", "one"));
    const s = await serve();
    const refused = async (what: string, r: Response) => {
      const body = (await r.json()) as Rec;
      check(r.status === 400 && body.ok === false && body.code === "bad-request", `${what}: not refused: ${r.status} ${JSON.stringify(body)}`);
      return body.error as string;
    };
    await refused("a/b", await call(s, "chat.read", { conversation: "a/b" }, false));
    await refused("..x..", await call(s, "chat.read", { conversation: "..x.." }, false));
    await refused(".hidden", await call(s, "chat.send", { conversation: ".hidden", message: "hi" }));
    await Bun.sleep(300);
    check(launches().length === 0, "an agent started");
    check(!existsSync(`${chatDir}/.hidden.jsonl`), "a file was made for .hidden");
  } else if (scenario === "07.6") {
    play(say("s1", "m1", "one"));
    const r = Bun.spawnSync([process.execPath, cli, "serve", "--no-such-flag"], { cwd: work, env, timeout: 20000 });
    const text = r.stdout.toString() + r.stderr.toString();
    check(r.exitCode !== 0, `exit code ${r.exitCode}: ${text}`);
    check(/unknown (flag|option).*--no-such-flag|--no-such-flag.*unknown/i.test(text), `no unknown option error: ${text}`);
    check(!/serving/.test(text), "a server started");
    check(!existsSync(`${work}/.werk/core.json`), "a lock was made");
    check(launches().length === 0, "an agent started");
  } else throw new Error(`no scenario ${scenario}`);
} catch (e) {
  failure = e;
}
for (const s of running) await s.stop();
if (failure) {
  console.log(String((failure as Error).stack ?? failure));
  process.exit(1);
}
console.log("ok");
process.exit(0);
