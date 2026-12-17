// Held-out steps of v0/14 (chat turns, the open card line, the early-exit retry, the dead conversation).
// Usage, from the checkout root: bun .werk-heldout/c14.ts <scenario>   (scenario: 14.1 .. 14.6)
//
// Every scenario runs this checkout's own command line (core/program/src/cli.ts) against a copy of $WERK_BASE,
// with the checkout's fake agent first on the search list. The pane has no client in this checkout, so a
// scenario reads what a pane draws from: the live updates of the event stream and the `chat.read` answer.
//
// The checkout's node_modules does not link the workspace packages, so the tracked source is copied to a scratch
// folder that holds its own links. The copy is the checkout's code, unchanged.
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const scenario = process.argv[2] ?? "";
const root = process.cwd();
const base = process.env.WERK_BASE;
if (!base) throw new Error("WERK_BASE is not set");

const scratchDirs: string[] = [];
const scratch = (prefix: string) => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  scratchDirs.push(dir);
  return dir;
};

/** The checkout's tracked files, copied, with a link for every workspace package. */
function product(): string {
  const dir = scratch("werk-c14-product-");
  const listed = Bun.spawnSync(["git", "ls-files", "-z"], { cwd: root }).stdout.toString().split("\0").filter(Boolean);
  for (const file of listed) {
    if (!existsSync(join(root, file))) continue;
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    cpSync(join(root, file), join(dir, file));
  }
  chmodSync(join(dir, "testing/fake-agent/bin/claude"), 0o755);
  mkdirSync(join(dir, "node_modules/@werk"), { recursive: true });
  const walk = (d: string, depth: number) => {
    if (depth > 3) return;
    for (const entry of readdirSync(join(dir, d), { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name === "node_modules") continue;
      const sub = join(d, entry.name);
      const pkg = join(dir, sub, "package.json");
      if (existsSync(pkg)) {
        const name = (JSON.parse(readFileSync(pkg, "utf8")) as { name?: string }).name;
        if (name?.startsWith("@werk/")) symlinkSync(join(dir, sub), join(dir, "node_modules", name));
      }
      walk(sub, depth + 1);
    }
  };
  for (const top of ["core", "ports", "adapters", "testing"]) walk(top, 0);
  return dir;
}

const prod = product();
const cli = join(prod, "core/program/src/cli.ts");
const fakeBin = join(prod, "testing/fake-agent/bin");

/** A copy of the base project. */
function project(): string {
  const dir = scratch("werk-c14-project-");
  cpSync(base as string, dir, { recursive: true });
  return dir;
}

const home = scratch("werk-c14-home-");
const scriptDir = scratch("werk-c14-script-");

function envFor(script: string): Record<string, string> {
  const env: Record<string, string> = {
    PATH: `${fakeBin}:${process.env.PATH ?? ""}`,
    HOME: home,
    WERK_FAKE_SCRIPT: script,
  };
  for (const name of ["WERK_PORT_FIRST", "WERK_PORT_LAST", "TMPDIR"]) {
    const value = process.env[name];
    if (value) env[name] = value;
  }
  return env;
}

// ---- the script of the fake agent -------------------------------------------------------------------------------
type Step = Record<string, unknown>;
const init = (id: string): Step => ({ event: { type: "system", subtype: "init", session_id: id } });
const stream = (event: unknown): Step => ({ event: { type: "stream_event", event } });
const assistant = (id: string, content: unknown): Step => ({ event: { type: "assistant", message: { id, content: [content] } } });
const result = (ms = 1500, cost = 0.02): Step => ({
  event: { type: "result", subtype: "success", is_error: false, total_cost_usd: cost, duration_ms: ms },
});
const wait = (ms: number): Step => ({ wait: ms });
const start = (id: string): Step[] => [
  stream({ type: "message_start", message: { id } }),
  stream({ type: "content_block_start", index: 0, content_block: { type: "text" } }),
];
const delta = (text: string): Step => stream({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text } });
/** A reply that streams, finishes its text and ends. */
const reply = (session: string, id: string, parts: string[], gap = 0): Step[] => [
  init(session),
  ...start(id),
  ...parts.flatMap((p) => (gap > 0 ? [delta(p), wait(gap)] : [delta(p)])),
  assistant(id, { type: "text", text: parts.join("") }),
  result(),
];
const play = (path: string, ...replies: Step[][]) => writeFileSync(path, JSON.stringify({ roles: { chat: { replies } } }));
interface Launch {
  kind: string;
  launch: number;
  args?: string[];
  text?: string;
}
const launches = (script: string): Launch[] => {
  const path = `${script}.launches.jsonl`;
  return existsSync(path)
    ? readFileSync(path, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l) as Launch)
    : [];
};
const messagesOf = (script: string) => launches(script).filter((l) => l.kind === "message").map((l) => l.text ?? "");
const launchesOf = (script: string) => launches(script).filter((l) => l.kind === "launch");

// ---- the server --------------------------------------------------------------------------------------------------
interface Update {
  type: string;
  turn?: string;
  [key: string]: unknown;
}
interface Server {
  url: string;
  updates: Update[];
  proc: ReturnType<typeof Bun.spawn>;
  env: Record<string, string>;
  dir: string;
  stop(): Promise<void>;
  waitFor(label: string, pred: (u: Update, all: Update[]) => boolean, ms?: number): Promise<Update>;
}
const servers: Server[] = [];

async function startServer(dir: string, script: string): Promise<Server> {
  const env = envFor(script);
  const proc = Bun.spawn([process.execPath, cli, "serve"], { cwd: dir, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const reader = (proc.stdout as ReadableStream<Uint8Array>).getReader();
  const decoder = new TextDecoder();
  let seen = "";
  let url = "";
  while (!url) {
    const { value, done } = await reader.read();
    if (done) throw new Error(`werk serve ended before it served: ${seen}${await new Response(proc.stderr as ReadableStream).text()}`);
    seen += decoder.decode(value, { stream: true });
    url = /serving .* at (http:\/\/\S+)/.exec(seen)?.[1] ?? "";
  }
  void (async () => {
    for (;;) if ((await reader.read()).done) break;
  })();
  const updates: Update[] = [];
  const abort = new AbortController();
  const listeners = new Set<() => void>();
  void (async () => {
    try {
      const response = await fetch(`${url}/api/events`, { signal: abort.signal });
      let pending = "";
      for await (const bytes of response.body as unknown as AsyncIterable<Uint8Array>) {
        const blocks = (pending + decoder.decode(bytes, { stream: true })).split("\n\n");
        pending = blocks.pop() ?? "";
        for (const block of blocks) {
          if (!block.split("\n").some((l) => l.startsWith("event: chat"))) continue;
          const data = block
            .split("\n")
            .filter((l) => l.startsWith("data:"))
            .map((l) => l.slice(5).replace(/^ /, ""))
            .join("\n");
          updates.push(JSON.parse(data) as Update);
        }
        for (const fn of [...listeners]) fn();
      }
    } catch {
      // The stream ends with the server.
    }
  })();
  const server: Server = {
    url,
    updates,
    proc,
    env,
    dir,
    async stop() {
      abort.abort();
      proc.kill("SIGTERM");
      await proc.exited;
    },
    waitFor(label, pred, ms = 15000) {
      return new Promise((resolve, reject) => {
        const check = () => {
          const found = updates.find((u) => pred(u, updates));
          if (found) {
            listeners.delete(check);
            clearTimeout(timer);
            resolve(found);
          }
        };
        const timer = setTimeout(() => {
          listeners.delete(check);
          reject(new Error(`timed out waiting for ${label}; updates so far: ${JSON.stringify(updates)}`));
        }, ms);
        listeners.add(check);
        check();
      });
    },
  };
  servers.push(server);
  return server;
}

async function token(url: string): Promise<string> {
  const html = await (await fetch(`${url}/`)).text();
  const m = /<meta name="werk-token" content="([^"]+)"/.exec(html);
  if (!m) throw new Error("the served page holds no token");
  return m[1] as string;
}
async function op<T = any>(url: string, name: string, body: unknown = {}, allowFail = false): Promise<T> {
  const response = await fetch(`${url}/api/${name}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-werk-token": await token(url) },
    body: JSON.stringify(body),
  });
  const envelope = (await response.json()) as { ok: boolean; result?: T; error?: string };
  if (!envelope.ok && !allowFail) throw new Error(`${name} failed: ${envelope.error}`);
  return (envelope.ok ? envelope.result : envelope) as T;
}
const send = (s: Server, message: string, card?: string) => op<{ turn: string }>(s.url, "chat.send", { message, ...(card === undefined ? {} : { card }) });
const readChat = (s: Server) =>
  op<{ messages: { speaker: string; kind: string; text: string; turn?: string }[]; turns: { turn: string; started: boolean }[]; dead: { error: string } | null }>(
    s.url,
    "chat.read",
  );
/** A map verb of the command line, run in the project against the live server. */
async function werk(s: Server, ...args: string[]): Promise<string> {
  const proc = Bun.spawn([process.execPath, cli, ...args], { cwd: s.dir, env: s.env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  if (code !== 0) throw new Error(`werk ${args.join(" ")} exit ${code}: ${out}${err}`);
  return out;
}

// ---- checks ------------------------------------------------------------------------------------------------------
const failures: string[] = [];
function check(ok: boolean, what: string) {
  if (!ok) failures.push(what);
}
const index = (updates: Update[], pred: (u: Update) => boolean) => updates.findIndex(pred);

/** What a pane draws is not in this checkout: look for the text in the page that the server serves, and in its scripts. */
async function paneShows(s: Server, texts: string[]): Promise<string[]> {
  const html = await (await fetch(`${s.url}/`)).text();
  let all = html;
  for (const m of html.matchAll(/<(?:script|link)[^>]*(?:src|href)="([^"]+)"/g)) {
    try {
      all += await (await fetch(new URL(m[1] as string, `${s.url}/`))).text();
    } catch {
      // A missing asset shows nothing.
    }
  }
  return texts.filter((t) => !all.includes(t));
}

async function finish(paneMissing: string[]): Promise<never> {
  for (const s of servers) await s.stop().catch(() => {});
  for (const d of scratchDirs) rmSync(d, { recursive: true, force: true });
  if (failures.length > 0) {
    console.log(`FAIL (server): ${failures.join("; ")}`);
  }
  if (paneMissing.length > 0) console.log(`PANE MISSING: the page the server serves holds no ${paneMissing.map((t) => `"${t}"`).join(", ")}`);
  if (failures.length === 0 && paneMissing.length === 0) console.log("PASS");
  process.exit(failures.length === 0 && paneMissing.length === 0 ? 0 : 1);
}

async function addCards(s: Server) {
  await werk(s, "add", "checkout", "--title", "Checkout retries", "--why", "Payments fail now and then, so a retry saves the order.", "--who", "me", "--parent", "what");
  await werk(s, "add", "retry-count", "--title", "Retry count", "--why", "How many tries are fair.", "--parent", "checkout");
  await werk(s, "add", "payments", "--title", "Payment gateway", "--why", "The gateway sets the limits.", "--parent", "what");
  for (const id of ["checkout", "retry-count", "payments"]) await werk(s, "accept", id, "--actor", "you");
  await werk(s, "link", "checkout", "payments", "--type", "depends_on", "--why", "The retry follows the gateway limits.");
}

// ---- scenarios ---------------------------------------------------------------------------------------------------
async function s141() {
  const dir = project();
  const script = join(scriptDir, "s.json");
  play(
    script,
    // the first reply streams slowly, so the second message arrives while it streams
    [init("s1"), ...start("m1"), delta("First "), wait(2500), delta("second "), wait(300), delta("third."), assistant("m1", { type: "text", text: "First second third." }), result(2400, 0.05)],
    reply("s1", "m2", ["Ghosts: none."]),
  );
  const s = await startServer(dir, script);
  await addCards(s);
  const A = "Summarise the open cards";
  const B = "Also list the ghosts";
  const turnA = (await send(s, A, "checkout")).turn;
  await s.waitFor("first part of the reply", (u) => u.type === "chat.token" && u.turn === turnA);
  const turnB = (await send(s, B, "checkout")).turn;
  check(turnA !== turnB, "the two messages share a turn name");
  const waiting = await readChat(s);
  const tA = waiting.turns.find((t) => t.turn === turnA);
  const tB = waiting.turns.find((t) => t.turn === turnB);
  check(tA?.started === true, "the first turn is not marked started while it streams");
  check(tB !== undefined && tB.started === false, "the second turn is not held as waiting (started false) while the first reply streams");
  const spoken = waiting.messages.filter((m) => m.speaker === "person" && m.kind === "spoken");
  check(spoken.some((m) => m.text === A && m.turn === turnA) && spoken.some((m) => m.text === B && m.turn === turnB), "the thread lacks a message with its own turn");
  check(
    spoken.findIndex((m) => m.text === A) < spoken.findIndex((m) => m.text === B),
    "the second message is not after the first in the thread",
  );
  check(index(s.updates, (u) => u.type === "chat.turn_start" && u.turn === turnB) < 0, "the second turn started while the first reply streamed");

  const end = await s.waitFor("the end of the first reply", (u) => u.type === "chat.turn_end" && u.turn === turnA);
  check(end.ok === true && end.durationMs === 2400 && end.costUsd === 0.05, `the end line of the first reply lacks its duration and cost: ${JSON.stringify(end)}`);
  await s.waitFor("the reply to the second message", (u) => u.type === "chat.turn_end" && u.turn === turnB);

  const u = s.updates;
  const startB = index(u, (x) => x.type === "chat.turn_start" && x.turn === turnB);
  const endA = index(u, (x) => x.type === "chat.turn_end" && x.turn === turnA);
  check(startB > endA && endA >= 0, "the second turn did not start after the end of the first");
  const aParts = u.map((x, i) => ({ x, i })).filter(({ x }) => (x.type === "chat.token" || x.type === "chat.block") && x.turn === turnA);
  check(aParts.length >= 4, `too few parts of the first reply carry its turn (${aParts.length})`);
  check(aParts.every(({ i }) => i < endA), "a part of the first reply came after its end line");
  const aTexts = aParts.filter(({ x }) => x.type === "chat.token").map(({ x }) => String(x.text)).join("");
  check(aTexts === "First second third.", `the streamed parts of the first reply are wrong: ${aTexts}`);
  const bParts = u.map((x, i) => ({ x, i })).filter(({ x }) => (x.type === "chat.token" || x.type === "chat.block") && x.turn === turnB);
  check(bParts.length > 0 && bParts.every(({ i }) => i > startB), "the reply to the second message does not follow the second turn start");
  check(
    u.filter((x) => (x.type === "chat.token" || x.type === "chat.block") && x.turn !== turnA && x.turn !== turnB).length === 0,
    "a part of a reply carries a foreign turn",
  );
  const after = await readChat(s);
  check(after.turns.length === 0, "a turn is still open after both replies ended");
  const agentB = after.messages.filter((m) => m.speaker === "agent" && m.turn === turnB).map((m) => m.text);
  check(agentB.includes("Ghosts: none."), "the reply to the second message is not in the thread under its turn");
  const agentA = after.messages.filter((m) => m.speaker === "agent" && m.turn === turnA).map((m) => m.text);
  check(agentA.includes("First second third."), "the first reply is not in the thread under its turn");
  await finish(await paneShows(s, ["waits for the reply above"]));
}

async function s142() {
  const dir = project();
  const script = join(scriptDir, "s.json");
  play(script, reply("s1", "m1", ["Done."]), reply("s1", "m2", ["Logged."]), reply("s1", "m3", ["It needs a why."]));
  const s = await startServer(dir, script);
  await addCards(s);
  const t1 = (await send(s, "Make it three tries", "checkout")).turn;
  await s.waitFor("end of turn 1", (u) => u.type === "chat.turn_end" && u.turn === t1);
  const t2 = (await send(s, "And log each try", "checkout")).turn;
  await s.waitFor("end of turn 2", (u) => u.type === "chat.turn_end" && u.turn === t2);
  const t3 = (await send(s, "What does this card need?", "retry-count")).turn;
  await s.waitFor("end of turn 3", (u) => u.type === "chat.turn_end" && u.turn === t3);
  const got = messagesOf(script);
  check(got.length === 3, `the agent got ${got.length} messages, not 3`);
  const [m1 = "", m2 = "", m3 = ""] = got;
  check(m1.startsWith("[") && m1.includes("#checkout") && m1.split("\n")[0]?.includes("Checkout retries") === true, `turn 1 does not start with the id and title: ${JSON.stringify(m1)}`);
  const line = (label: string, text: string) => text.split("\n").find((l) => l.startsWith(`${label}:`));
  check(line("kind", m1)?.includes("card") === true, "turn 1 has no kind line");
  check(line("status", m1)?.includes("open") === true, "turn 1 has no status line");
  check(line("who decides", m1)?.includes("me") === true, "turn 1 has no who decides line");
  check(line("why", m1)?.includes("Payments fail now and then") === true, "turn 1 has no why line");
  check(line("children", m1)?.includes("retry-count") === true && line("children", m1)?.includes("Retry count") === true, "turn 1 has no children line with the child");
  check(line("depends_on", m1)?.includes("payments") === true && line("depends_on", m1)?.includes("Payment gateway") === true, `turn 1 has no depends_on line with its target: ${JSON.stringify(m1)}`);
  check(m1.includes("Make it three tries"), "turn 1 lacks the person's words");
  const first2 = m2.split("\n")[0] ?? "";
  check(first2.includes("#checkout") && first2.includes("Checkout retries"), `turn 2 has no one-line reminder naming the id and title: ${JSON.stringify(m2)}`);
  check(!/^(kind|status|why|children|depends_on|who decides):/m.test(m2), "turn 2 carries a card block");
  check(m2.includes("And log each try"), "turn 2 lacks the person's words");
  const first3 = m3.split("\n")[0] ?? "";
  check(first3.includes("#retry-count") && first3.includes("Retry count"), `turn 3 does not name the new card: ${JSON.stringify(m3)}`);
  check(line("kind", m3) !== undefined && line("status", m3) !== undefined && line("why", m3)?.includes("How many tries are fair") === true, `turn 3 has not the whole block of the new card: ${JSON.stringify(m3)}`);
  check(m3.includes("What does this card need?"), "turn 3 lacks the person's words");
  await finish([]);
}

async function earlyCrash(label: string, stderr: string): Promise<Step[]> {
  void label;
  return [{ stderr }, { crash: 1 }];
}

async function s143() {
  const dir = project();
  const script = join(scriptDir, "s.json");
  const unknown = await earlyCrash("unknown", "something unexpected happened in the agent");
  const login = await earlyCrash("login", "Not logged in · Please run /login");
  play(script, unknown, reply("s1", "m2", ["Retry answered."]), login);
  let s = await startServer(dir, script);
  const text1 = "Make it three tries";
  const t1 = (await send(s, text1, "what")).turn;
  await s.waitFor("end of the retried turn", (u) => u.type === "chat.turn_end" && u.turn === t1);
  const end1 = s.updates.find((u) => u.type === "chat.turn_end" && u.turn === t1) as Update;
  check(end1.ok === true, `the retried turn did not end well: ${JSON.stringify(end1)}`);
  const ls = launchesOf(script);
  check(ls.length === 2, `the message did not run exactly once more (launches: ${ls.length})`);
  check(JSON.stringify(ls[0]?.args) === JSON.stringify(ls[1]?.args), `the retry is not on the same session: ${JSON.stringify(ls.map((l) => l.args))}`);
  const ms = messagesOf(script);
  check(ms.length === 2 && ms[0] === ms[1] && ms[0]?.includes(text1) === true, "the retry did not carry the same message");
  const chat1 = await readChat(s);
  check(chat1.dead === null, "the conversation is marked dead after the retry");
  check(s.updates.every((u) => !(u.type === "chat.dead" && u.error !== null)), "a dead update came after the retried exit");
  check(chat1.messages.some((m) => m.speaker === "agent" && m.text === "Retry answered."), "the thread lacks the reply to the retry");
  check(chat1.messages.filter((m) => m.speaker === "person" && m.kind === "spoken" && m.text === text1).length === 1, "the message is not in the thread exactly once");

  // A new server on the same project: the stored session is resumed by a fresh agent, so the next exit is an early one.
  await s.stop();
  s = await startServer(dir, script);
  const text2 = "And log each try";
  const t2 = (await send(s, text2, "what")).turn;
  const deadUpdate = await s.waitFor("the dead update", (u) => u.type === "chat.dead" && u.error !== null);
  check(launchesOf(script).length === 3, `a retry ran after the login error (launches: ${launchesOf(script).length})`);
  check(messagesOf(script).length === 3, "the message ran again after the login error");
  const end2 = s.updates.find((u) => u.type === "chat.turn_end" && u.turn === t2);
  check(end2 !== undefined && end2.ok === false, `the message did not end as not delivered: ${JSON.stringify(end2)}`);
  check(String(deadUpdate.error).includes("Not logged in · Please run /login"), `the dead error lacks the full error output: ${deadUpdate.error}`);
  const chat2 = await readChat(s);
  check(chat2.dead !== null && chat2.dead.error.includes("Not logged in · Please run /login"), "chat.read does not say the conversation is dead with the full error");
  check(chat2.messages.some((m) => m.speaker === "person" && m.kind === "spoken" && m.text === text2), "the message is not in the thread");
  await finish(await paneShows(s, ["Your message was not delivered. Send it again."]));
}

async function s144() {
  const dir = project();
  const script = join(scriptDir, "s.json");
  play(
    script,
    [
      init("s1"),
      ...start("m1"),
      delta("Part of the reply"),
      { ask: { id: "q1", tool: "Bash", input: { command: "rm -rf x" } } },
      wait(2500),
      { stderr: "segmentation fault in the agent" },
      { crash: 139 },
    ],
    reply("s2", "m3", ["Back again."]),
  );
  const s = await startServer(dir, script);
  const A = "Summarise the open cards";
  const B = "Also list the ghosts";
  const turnA = (await send(s, A, "what")).turn;
  await s.waitFor("a part of the reply to A", (u) => u.type === "chat.token" && u.turn === turnA);
  await s.waitFor("the open question", (u) => u.type === "chat.ask");
  const turnB = (await send(s, B, "what")).turn;
  const mid = await readChat(s);
  check(mid.turns.find((t) => t.turn === turnB)?.started === false, "message B does not wait");
  check((await op<{ asks: unknown[] }>(s.url, "chat.asks")).asks.length === 1, "the question is not open before the crash");

  const dead = await s.waitFor("the dead update", (u) => u.type === "chat.dead" && u.error !== null);
  check(launchesOf(script).length === 1, `something ran again after the crash (launches: ${launchesOf(script).length})`);
  const endA = s.updates.find((u) => u.type === "chat.turn_end" && u.turn === turnA);
  const endB = s.updates.find((u) => u.type === "chat.turn_end" && u.turn === turnB);
  check(endA !== undefined && endA.ok === false && /exited before the reply ended/.test(String(endA.error)), `A does not end with "the agent exited before the reply ended": ${JSON.stringify(endA)}`);
  check(endB !== undefined && endB.ok === false && /exited before this message got an answer/.test(String(endB.error)), `B does not end with "the agent exited before this message got an answer": ${JSON.stringify(endB)}`);
  check(String(dead.error).includes("segmentation fault in the agent"), `the dead error lacks the error output: ${dead.error}`);
  const after = await readChat(s);
  check(after.turns.length === 0, "a turn is still open after the crash");
  check(after.dead !== null, "chat.read does not mark the conversation dead");
  const spoken = after.messages.filter((m) => m.speaker === "person" && m.kind === "spoken").map((m) => m.text);
  check(spoken.includes(A) && spoken.includes(B), "the words of A and B are not both in the thread");
  check((await op<{ asks: unknown[] }>(s.url, "chat.asks")).asks.length === 0, "the question is still open after the crash");
  check(s.updates.some((u) => u.type === "chat.ask_closed"), "no update closed the question");

  const turnC = (await send(s, "Are you back?", "what")).turn;
  await s.waitFor("the end of the new turn", (u) => u.type === "chat.turn_end" && u.turn === turnC);
  const endC = s.updates.find((u) => u.type === "chat.turn_end" && u.turn === turnC) as Update;
  check(endC.ok === true, "the new message was not answered");
  check(launchesOf(script).length === 2, "a new agent did not start for the new message");
  const alive = await readChat(s);
  check(alive.dead === null, "the conversation is still dead after the new message");
  check(s.updates.some((u) => u.type === "chat.dead" && u.error === null), "no update took the dead mark away");
  check(alive.messages.some((m) => m.speaker === "agent" && m.text === "Back again."), "the reply to the new message is not in the thread");
  // Before the new message the conversation said dead; a page draws the red line from that, with its Copy error control and restart hint.
  await finish(await paneShows(s, ["Copy error"]));
}

async function s145() {
  const dir = project();
  const script = join(scriptDir, "s.json");
  play(script, reply("s1", "m1", ["The plan is in the card."]));
  const s = await startServer(dir, script);
  const shown = await op<{ card: { title: string; kind: string; status: string } }>(s.url, "map.show", { id: "what" });
  const t = (await send(s, "What is the plan?")).turn;
  await s.waitFor("the end of the turn", (u) => u.type === "chat.turn_end" && u.turn === t);
  const got = messagesOf(script)[0] ?? "";
  const first = got.split("\n")[0] ?? "";
  check(first.includes("#what") && first.includes(shown.card.title), `the turn does not start with the requirements top card: ${JSON.stringify(got)}`);
  check(/^kind:/m.test(got) && /^status:/m.test(got), `the turn holds no whole block of the top card: ${JSON.stringify(got)}`);
  check(got.includes("What is the plan?"), "the turn lacks the person's words");
  check(!/holds no card/.test(got), "the turn says the map holds no such card");
  await finish([]);
}

async function s146() {
  const dir = project();
  const script = join(scriptDir, "s.json");
  play(script, reply("s1", "m1", ["It was discarded."]));
  const s = await startServer(dir, script);
  await werk(s, "add", "vanish", "--title", "A card that goes", "--why", "A short life.", "--parent", "what");
  await werk(s, "discard", "vanish");
  const gone = await op(s.url, "map.show", { id: "vanish" }, true);
  check((gone as { ok?: boolean }).ok === false, "the card is still in the map: the scenario cannot start");
  const t = (await send(s, "Why did it vanish?", "vanish")).turn;
  await s.waitFor("the end of the turn", (u) => u.type === "chat.turn_end" && u.turn === t);
  const got = messagesOf(script)[0] ?? "";
  const first = got.split("\n")[0] ?? "";
  check(first.includes("#vanish") && /map holds no card/.test(first), `the agent receives no line that names the id and says the map holds no card: ${JSON.stringify(got)}`);
  check(got.includes("Why did it vanish?"), "the turn lacks the person's words");
  const chat = await readChat(s);
  check(chat.messages.some((m) => m.speaker === "agent" && m.text === "It was discarded." && m.turn === t), "the pane thread lacks the reply to the message");
  check(chat.dead === null, "the conversation is dead");
  await finish([]);
}

const scenarios: Record<string, () => Promise<void>> = { "14.1": s141, "14.2": s142, "14.3": s143, "14.4": s144, "14.5": s145, "14.6": s146 };
const run = scenarios[scenario];
if (!run) {
  console.log(`no scenario ${scenario}`);
  process.exit(2);
}
const timeout = setTimeout(async () => {
  console.log("FAIL: the scenario ran out of time");
  for (const s of servers) await s.stop().catch(() => {});
  process.exit(1);
}, 90000);
run().catch(async (error) => {
  console.log(`FAIL: ${(error as Error).message}`);
  for (const s of servers) await s.stop().catch(() => {});
  for (const d of scratchDirs) rmSync(d, { recursive: true, force: true });
  process.exit(1);
});
void timeout;
