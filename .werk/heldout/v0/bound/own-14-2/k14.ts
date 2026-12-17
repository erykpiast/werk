// Held-out steps 14.1 to 14.6 (chat turns, the card the agent hears, the early-exit retry, the dead conversation).
// A real `werk serve` runs in a copy of the base project, with this checkout's fake agent first on the search list.
// The person's side is the wire: chat.send, chat.read and the live event stream. The agent's side is the fake's launch record.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";

const scenario = process.argv[2] as string;
const ROOT = process.env.K14_ROOT as string;
const WORK = process.env.K14_WORK as string;
const TMP = process.env.K14_TMP as string;
const TSCONFIG = process.env.K14_TSCONFIG as string;
const CLI = `${ROOT}/core/program/src/cli.ts`;
const script = join(TMP, "script.json");

type Rec = Record<string, any>;
type Upd = Record<string, any>;

const env = (): Record<string, string> => {
  const e: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined) e[k] = v;
  e.PATH = [`${ROOT}/.werk-heldout/k-bin`, ...(process.env.PATH ?? "").split(delimiter)].join(delimiter);
  e.WERK_FAKE_SCRIPT = script;
  e.K14_ROOT = ROOT;
  e.K14_TSCONFIG = TSCONFIG;
  return e;
};

const fails: string[] = [];
const expect = (cond: unknown, msg: string) => {
  if (!cond) fails.push(msg);
};
const need = (cond: unknown, msg: string) => {
  if (!cond) throw new Error(`FAIL: ${msg}`);
};

// ---- the fake agent's script ----
type Step = Record<string, unknown>;
const play = (...replies: Step[][]) => writeFileSync(script, JSON.stringify({ roles: { chat: { replies } } }));
const init = (id: string): Step => ({ event: { type: "system", subtype: "init", session_id: id } });
const stream = (event: unknown): Step => ({ event: { type: "stream_event", event } });
const assistant = (id: string, content: unknown): Step => ({ event: { type: "assistant", message: { id, content: [content] } } });
const result = (): Step => ({ event: { type: "result", subtype: "success", is_error: false, total_cost_usd: 0.25, duration_ms: 1500 } });
const wait = (ms: number): Step => ({ wait: ms });
/** A text block that streams as tokens and then finishes. */
const said = (id: string, words: string): Step[] => [
  stream({ type: "message_start", message: { id } }),
  stream({ type: "content_block_start", index: 0, content_block: { type: "text" } }),
  stream({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: words } }),
  assistant(id, { type: "text", text: words }),
];
/** Whether any file of the product, apart from tests, holds these words. */
const hasWords = (words: string): boolean =>
  Bun.spawnSync(["grep", "-rlF", "--exclude=*.test.ts", words, `${ROOT}/core`, `${ROOT}/adapters`, `${ROOT}/ports`]).stdout.toString().trim() !== "";
const records = (): Rec[] =>
  existsSync(`${script}.launches.jsonl`)
    ? readFileSync(`${script}.launches.jsonl`, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l))
    : [];
const launches = () => records().filter((r) => r.kind === "launch");
const heard = () => records().filter((r) => r.kind === "message");

async function until(done: () => boolean, what: string, ms = 20000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (done()) return;
    await Bun.sleep(25);
  }
  throw new Error(`FAIL: timed out waiting for ${what}`);
}

// ---- the project: this checkout's command line ----
function werk(...args: string[]): string {
  const r = Bun.spawnSync([process.execPath, "--tsconfig-override", TSCONFIG, CLI, ...args], { cwd: WORK, env: env() });
  need(r.exitCode === 0, `werk ${args.join(" ")} exited ${r.exitCode}: ${r.stdout}${r.stderr}`);
  return r.stdout.toString();
}
function card(id: string, title: string, why: string, parent: string, more: string[] = []) {
  werk("add", id, "--title", title, "--why", why, "--parent", parent, ...more, "--actor", "you");
  werk("accept", id, "--actor", "you");
}

// ---- the server ----
interface Server {
  url: string;
  updates: Upd[];
  stop: () => Promise<void>;
}
const running: Server[] = [];
async function serve(): Promise<Server> {
  const proc = Bun.spawn([process.execPath, "--hot", "--tsconfig-override", TSCONFIG, CLI, "serve"], {
    cwd: WORK,
    env: env(),
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  const decoder = new TextDecoder();
  const reader = (proc.stdout as ReadableStream<Uint8Array>).getReader();
  let seen = "";
  let url = "";
  while (!url) {
    const { value, done } = await reader.read();
    if (done) throw new Error(`FAIL: serve ended before it served: ${seen}${await new Response(proc.stderr as ReadableStream).text()}`);
    seen += decoder.decode(value, { stream: true });
    url = /serving .* at (http:\/\/\S+)/.exec(seen)?.[1] ?? "";
  }
  void (async () => {
    try {
      for (;;) if ((await reader.read()).done) break;
    } catch {}
  })();
  const updates: Upd[] = [];
  const abort = new AbortController();
  let open: () => void = () => {};
  const opened = new Promise<void>((r) => (open = r));
  void (async () => {
    try {
      const res = await fetch(`${url}/api/events`, { signal: abort.signal });
      let pending = "";
      for await (const bytes of res.body as unknown as AsyncIterable<Uint8Array>) {
        open();
        const blocks = (pending + decoder.decode(bytes, { stream: true })).split("\n\n");
        pending = blocks.pop() ?? "";
        for (const block of blocks) {
          if (!/^event: chat$/m.test(block)) continue;
          const data = [...block.matchAll(/^data: ?(.*)$/gm)].map((m) => m[1]).join("\n");
          updates.push(JSON.parse(data));
        }
      }
    } catch {}
  })();
  await Promise.race([opened, Bun.sleep(5000)]);
  const server: Server = {
    url,
    updates,
    async stop() {
      abort.abort();
      proc.kill("SIGTERM");
      await Promise.race([proc.exited, Bun.sleep(5000)]);
      try {
        proc.kill("SIGKILL");
      } catch {}
    },
  };
  running.push(server);
  return server;
}
let tokenCache = new Map<string, string>();
async function token(s: Server): Promise<string> {
  const known = tokenCache.get(s.url);
  if (known) return known;
  const html = await (await fetch(`${s.url}/`)).text();
  const t = /<meta name="werk-token" content="([A-Za-z0-9]+)"/.exec(html)?.[1];
  need(t, "the served page holds no token");
  tokenCache.set(s.url, t as string);
  return t as string;
}
async function op(s: Server, name: string, body: unknown, withToken = true): Promise<any> {
  const res = await fetch(`${s.url}/api/${name}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(withToken ? { "x-werk-token": await token(s) } : {}) },
    body: JSON.stringify(body),
  });
  const env = (await res.json()) as { ok: boolean; result?: any; error?: string };
  need(env.ok, `${name} refused: ${env.error}`);
  return env.result;
}
const send = (s: Server, message: string, turn: string, card?: string) => op(s, "chat.send", { message, turn, ...(card === undefined ? {} : { card }) });
const read = (s: Server) => op(s, "chat.read", {}, false) as Promise<{ messages: Rec[]; turns: Rec[]; dead: { error: string } | null }>;
const ofTurn = (s: Server, type: string, turn: string) => s.updates.filter((u) => u.type === type && u.turn === turn);

// ---- the scenarios ----
async function s141() {
  play(
    [init("s1"), ...said("a1", "Three cards are open."), wait(2500), ...said("a2", "One is blocked."), result()],
    [...said("b1", "Two ghosts."), result()],
  );
  const s = await serve();
  card("retries", "Checkout retries", "Payments fail now and then.", "what");
  const first = "Summarise the open cards";
  const second = "Also list the ghosts";
  await send(s, first, "ta", "retries");
  await until(() => ofTurn(s, "chat.block", "ta").length >= 1, "the first part of the first reply");
  await send(s, second, "tb", "retries");

  // The second message sits below the first reply, and it waits.
  const mid = await read(s);
  const spoken = (turn: string) => mid.messages.findIndex((m) => m.turn === turn && m.kind === "spoken" && m.speaker === "person");
  const part1 = mid.messages.findIndex((m) => m.turn === "ta" && m.speaker === "agent" && m.text === "Three cards are open.");
  expect(spoken("ta") >= 0 && mid.messages[spoken("ta")]?.text === first, "the first message is not in the thread");
  expect(spoken("tb") >= 0 && mid.messages[spoken("tb")]?.text === second, "the second message is not in the thread");
  expect(part1 >= 0 && spoken("tb") > part1, "the second message is not below the first reply's first part");
  expect(
    JSON.stringify(mid.turns) === JSON.stringify([{ turn: "ta", started: true }, { turn: "tb", started: false }]),
    `the server does not hold the second turn as waiting: ${JSON.stringify(mid.turns)}`,
  );
  expect(ofTurn(s, "chat.turn_start", "tb").length === 0, "the second turn started while the first reply streams");

  await until(() => ofTurn(s, "chat.turn_end", "tb").length === 1, "the end of the second reply");
  // Each later part of the first reply is the first turn's, and ends before the second turn starts.
  const order = s.updates.filter((u) => ["chat.turn_start", "chat.turn_end", "chat.block"].includes(u.type)).map((u) => `${u.type.slice(5)}:${u.turn}:${u.text ?? ""}`);
  const want = [
    "turn_start:ta:",
    "block:ta:Three cards are open.",
    "block:ta:One is blocked.",
    "turn_end:ta:",
    "turn_start:tb:",
    "block:tb:Two ghosts.",
    "turn_end:tb:",
  ];
  expect(JSON.stringify(order) === JSON.stringify(want), `the updates are not in turn order: ${JSON.stringify(order)}`);
  const end = ofTurn(s, "chat.turn_end", "ta")[0];
  expect(end?.ok === true && end.durationMs === 1500 && end.costUsd === 0.25, `the first end does not carry its duration and cost: ${JSON.stringify(end)}`);
  expect(hasWords("waits for the reply above"), "no screen of the product holds the mark: waits for the reply above");
  const after = await read(s);
  expect(after.turns.length === 0, `a turn is still open: ${JSON.stringify(after.turns)}`);
  const own = (turn: string) => after.messages.filter((m) => m.turn === turn && m.kind === "spoken").map((m) => `${m.speaker}:${m.text}`);
  expect(JSON.stringify(own("ta")) === JSON.stringify([`person:${first}`, "agent:Three cards are open.", "agent:One is blocked."]), `the first turn's lines: ${JSON.stringify(own("ta"))}`);
  expect(JSON.stringify(own("tb")) === JSON.stringify([`person:${second}`, "agent:Two ghosts."]), `the second turn's lines: ${JSON.stringify(own("tb"))}`);
}

async function s142() {
  play([init("s1"), result()], [result()], [result()]);
  const s = await serve();
  card("retries", "Checkout retries", "Payments fail now and then.", "what", ["--who", "you"]);
  card("backoff", "Backoff between tries", "Each try waits longer.", "retries");
  card("pay-api", "Payment API", "The retries call it.", "how");
  werk("link", "retries", "pay-api", "--type", "depends_on", "--why", "Every try calls the payment API.", "--actor", "you");
  await send(s, "Make it three tries", "t1", "retries");
  await until(() => heard().length === 1, "the agent to get message 1");
  const one = heard()[0]?.text as string;
  need(launches().length === 1, "the first message did not start one agent");
  expect(/^\[the map is now at #retries — Checkout retries\]\n/.test(one), `turn 1 does not start with the id and title: ${JSON.stringify(one)}`);
  expect(/\nkind: card\n/.test(one), "turn 1 has no kind line");
  expect(/\nstatus: open\n/.test(one), "turn 1 has no status line");
  expect(/\nwho decides: you\n/.test(one), "turn 1 has no who decides line");
  expect(/\nwhy: Payments fail now and then\.\n/.test(one), "turn 1 has no why line");
  expect(/\nchildren: #backoff Backoff between tries\n/.test(one), "turn 1 has no children line");
  expect(/\ndepends_on: #pay-api Payment API\n/.test(one), "turn 1 has no depends_on line for the target");
  expect(one.endsWith("\n\nMake it three tries"), "turn 1 does not end with the person's words");

  await until(() => ofTurn(s, "chat.turn_end", "t1").length === 1, "the end of turn 1");
  await send(s, "And log each try", "t2", "retries");
  await until(() => heard().length === 2, "the agent to get message 2");
  const two = heard()[1]?.text as string;
  expect(two === "[still on #retries — Checkout retries]\n\nAnd log each try", `turn 2 is not a one-line reminder: ${JSON.stringify(two)}`);
  expect(!/kind:|status:|why:|children:|depends_on:/.test(two), "turn 2 carries a card block");

  await until(() => ofTurn(s, "chat.turn_end", "t2").length === 1, "the end of turn 2");
  await send(s, "What does this card need?", "t3", "pay-api");
  await until(() => heard().length === 3, "the agent to get message 3");
  const three = heard()[2]?.text as string;
  expect(/^\[the map is now at #pay-api — Payment API\]\n/.test(three), `turn 3 does not start with the new card: ${JSON.stringify(three)}`);
  expect(/\nkind: card\n/.test(three) && /\nwhy: The retries call it\.\n/.test(three), `turn 3 has no whole block: ${JSON.stringify(three)}`);
  expect(launches().length === 1, "a second agent started");
}

async function s143() {
  // Phase 1: an unknown error before anything is written.
  // Replies are counted by message across launches: the first message, its retry, then the message of phase 2.
  play(
    [{ stderr: "boom: something unknown broke" }, { crash: 1 }],
    [init("s1"), ...said("r1", "Here is the reply to the retry."), result()],
    [{ stderr: "Not logged in." }, { stderr: "Please run /login to sign in." }, { crash: 1 }],
  );
  let s = await serve();
  await send(s, "Please try", "t1");
  await until(() => ofTurn(s, "chat.turn_end", "t1").length === 1 || s.updates.some((u) => u.type === "chat.dead"), "the retry to end");
  await Bun.sleep(300);
  const ls = launches();
  expect(ls.length === 2, `the message did not run exactly once more: ${ls.length} launches`);
  const resume = (r: Rec) => ((r.args as string[]).includes("--resume") ? (r.args as string[])[(r.args as string[]).indexOf("--resume") + 1] : "");
  expect(ls.length === 2 && resume(ls[0] as Rec) === resume(ls[1] as Rec), "the retry is not on the same session");
  expect(heard().length === 2 && heard()[0]?.text === heard()[1]?.text, "the retry does not carry the same message");
  const r1 = await read(s);
  expect(r1.messages.some((m) => m.speaker === "agent" && m.text === "Here is the reply to the retry."), "the reply to the retry is not in the thread");
  expect(r1.dead === null && !s.updates.some((u) => u.type === "chat.dead" && u.error !== null), "the conversation was marked dead after a retry that worked");
  const end = ofTurn(s, "chat.turn_end", "t1")[0];
  expect(end?.ok === true, `the retried turn did not end well: ${JSON.stringify(end)}`);
  await s.stop();
  running.pop();

  // Phase 2: the person sends another message, and the agent exits at once with a login error.
  const before = launches().length;
  tokenCache = new Map();
  s = await serve();
  await send(s, "Try again", "t2");
  await until(() => s.updates.some((u) => u.type === "chat.dead" && u.error !== null), "the conversation to be marked dead");
  await Bun.sleep(400);
  expect(launches().length === before + 1, `a retry ran after a login error: ${launches().length - before} launches`);
  const r2 = await read(s);
  expect(r2.dead !== null && /Not logged in\./.test(r2.dead.error) && /Please run \/login to sign in\./.test(r2.dead.error), `the dead state lacks the full error output: ${JSON.stringify(r2.dead)}`);
  expect(r2.messages.some((m) => m.speaker === "person" && m.kind === "spoken" && m.text === "Try again"), "the message is gone from the thread");
  const end2 = ofTurn(s, "chat.turn_end", "t2")[0];
  expect(end2?.ok === false, `the turn did not end with an error: ${JSON.stringify(end2)}`);
  // The pane's words: nothing in the product writes them.
  expect(hasWords("Your message was not delivered. Send it again."), "no part of the product holds the words: Your message was not delivered. Send it again.");
}

async function s144() {
  play(
    [
      init("s1"),
      ...said("a1", "Half of the reply"),
      { ask: { id: "q1", tool: "Bash", input: { command: "ls" } } },
      wait(1500),
      { stderr: "the agent broke on its own" },
      { crash: 3 },
    ],
    [init("s2"), ...said("c1", "A new agent answers."), result()],
  );
  const s = await serve();
  await send(s, "Message A", "ta");
  await until(() => ofTurn(s, "chat.block", "ta").length >= 1, "the first part of the reply to A");
  await send(s, "Message B", "tb");
  need(JSON.stringify((await read(s)).turns) === JSON.stringify([{ turn: "ta", started: true }, { turn: "tb", started: false }]), "message B does not wait");
  await until(() => s.updates.some((u) => u.type === "chat.dead" && u.error !== null), "the conversation to be marked dead");
  await Bun.sleep(400);
  expect(launches().length === 1, "an agent ran again after a late exit");
  const ea = ofTurn(s, "chat.turn_end", "ta")[0];
  const eb = ofTurn(s, "chat.turn_end", "tb")[0];
  expect(ea?.ok === false && /before the reply ended/.test(ea.error ?? ""), `the end of A does not say the agent exited before the reply ended: ${JSON.stringify(ea)}`);
  expect(eb?.ok === false && /before this message got an answer/.test(eb.error ?? ""), `the end of B does not say it got no answer: ${JSON.stringify(eb)}`);
  const dead = await read(s);
  const words = dead.messages.filter((m) => m.kind === "spoken" && m.speaker === "person").map((m) => m.text);
  expect(JSON.stringify(words) === JSON.stringify(["Message A", "Message B"]), `the words of A and B are not kept: ${JSON.stringify(words)}`);
  expect(dead.dead !== null && /broke on its own/.test(dead.dead.error), `no dead state with the error: ${JSON.stringify(dead.dead)}`);
  expect(dead.turns.length === 0, "a turn is still open");
  const asks = await op(s, "chat.asks", {}, false);
  expect(asks.asks.length === 0, "an open question stays");
  expect(s.updates.some((u) => u.type === "chat.ask_closed" && u.id === "q1"), "the open question was not closed for the pages");
  // The pane's words: the product holds no screen that draws them.
  expect(hasWords("Copy error"), "no screen of the product holds a Copy error control");

  const next = s.updates.length;
  await send(s, "Message C", "tc");
  await until(() => ofTurn(s, "chat.turn_end", "tc").length === 1, "the reply to the new message");
  expect(launches().length === 2, "a new agent did not start");
  const after = await read(s);
  expect(after.dead === null, "the conversation is still dead");
  expect(s.updates.slice(next).some((u) => u.type === "chat.dead" && u.error === null), "the red line did not go: no chat.dead with a null error");
  expect(after.messages.some((m) => m.speaker === "agent" && m.text === "A new agent answers."), "the new agent's answer is not in the thread");
}

async function s145() {
  play([init("s1"), ...said("a1", "The plan is the map."), result()]);
  const s = await serve();
  card("retries", "Checkout retries", "Payments fail now and then.", "what");
  await send(s, "What is the plan?", "t1");
  await until(() => heard().length === 1, "the agent to get the message");
  const text = heard()[0]?.text as string;
  expect(/^\[the map is now at #what — [^\n\]]+\]\n/.test(text), `the turn does not start with the id and title of #what: ${JSON.stringify(text)}`);
  expect(/\nkind: card\n/.test(text), "no kind line");
  expect(/\nstatus: decided\n/.test(text), "no status line");
  expect(/\nchildren: .*#retries Checkout retries/.test(text), "no children line with the child card");
  expect(text.endsWith("\n\nWhat is the plan?"), "the person's words are not last");
  await until(() => ofTurn(s, "chat.turn_end", "t1").length === 1, "the end of the turn");
}

async function s146() {
  play([init("s1"), ...said("a1", "That card is gone from the map."), result()]);
  const s = await serve();
  werk("add", "gone", "--title", "Soon gone", "--why", "A card that goes.", "--parent", "what", "--actor", "you");
  werk("discard", "gone", "--actor", "you");
  await send(s, "Why did it vanish?", "t1", "gone");
  await until(() => heard().length === 1, "the agent to get the message");
  const text = heard()[0]?.text as string;
  expect(/^\[the map is now at #gone — the map holds no card with this id\]\n\nWhy did it vanish\?$/.test(text), `the agent does not hear that the map holds no card: ${JSON.stringify(text)}`);
  await until(() => ofTurn(s, "chat.turn_end", "t1").length === 1, "the end of the turn");
  const r = await read(s);
  expect(r.messages.some((m) => m.speaker === "agent" && m.text === "That card is gone from the map."), "the reply is not in the thread");
  expect(r.dead === null, "the conversation is dead");
}

const scenarios: Record<string, () => Promise<void>> = { "14.1": s141, "14.2": s142, "14.3": s143, "14.4": s144, "14.5": s145, "14.6": s146 };
let thrown: unknown;
try {
  const fn = scenarios[scenario];
  need(fn, `no scenario ${scenario}`);
  await (fn as () => Promise<void>)();
} catch (e) {
  thrown = e;
}
for (const s of running) await s.stop();
if (thrown) fails.unshift(String((thrown as Error).message ?? thrown));
if (fails.length > 0) {
  console.log(fails.map((f) => (f.startsWith("FAIL") ? f : `FAIL: ${f}`)).join("\n"));
  process.exit(1);
}
console.log("ok");
process.exit(0);
