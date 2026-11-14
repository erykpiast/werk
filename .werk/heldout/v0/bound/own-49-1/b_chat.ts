// Server and chat steps of v0/10, v0/21 and v0/26: a real server on a copy of the base project,
// with a scripted agent (the checkout's fake agent, or a held-out one) first on the search list.
import { chmodSync, existsSync, mkdirSync, readFileSync, readlinkSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { chromium } from "@playwright/test";
import {
  check, fakeBin, fakeEnv, liveEvents, post, records, root, run, scratch, startServer, tokenOf, until, werkRun, work,
  writeScript, type LiveEvent, type Rec, type Server,
} from "./b_common";

const scenario = process.argv[2] as string;
const dir = scratch("werk-bchat-");
const script = join(dir, "script.json");
const here = `${root}/.werk-heldout`;
const werk = (...args: string[]) => werkRun(undefined, work, ...args);
const ok = (...args: string[]): string => {
  const r = werk(...args);
  if (r.code !== 0) throw new Error(`FAIL: werk ${args.join(" ")} exit ${r.code}: ${r.out}${r.err}`);
  return r.out;
};
const INSTRUCTIONS = readFileSync(`${root}/server/agent/instructions.md`, "utf8").trim();
let n = 0;
const turnName = () => `t${++n}`;
const servers: Server[] = [];
const cleanup = async () => {
  for (const s of servers) await s.stop();
  if (process.env.WERK_B_DEBUG) {
    console.log("RECORDS", JSON.stringify(records(script)));
    for (const s of servers) console.log("SERVER", await new Response(s.proc.stderr as ReadableStream).text().catch(() => ""));
  }
};

/** A card with a why, accepted. */
function card(id: string, title: string, parent = "what") {
  ok("add", id, "--title", title, "--why", `Why of ${id}.`, "--parent", parent);
  ok("accept", id, "--actor", "you");
}
function decide(id: string) {
  ok("who", id, "me");
  ok("add", `${id}:opt0`, "--kind", "option", "--title", `Other way of ${id}`, "--why_not", "Weighed and lost.");
  ok("link", `${id}:opt0`, id, "--type", "alternative_to");
  ok("accept", `${id}:opt0`, "--actor", "you");
  ok("kill", id, "--form", "manual", "--text", "a test");
  ok("status", id, "decided");
}
/** The project holds no copy of werk's shipped files unless the step says so. */
function dropShipped(instructions: boolean) {
  if (instructions) rmSync(`${work}/server/agent/instructions.md`, { force: true });
  rmSync(`${work}/.claude/agents/test-scope.md`, { force: true });
}
const sid = "sess-b";
const se = (event: unknown, session = sid) => ({ event: { type: "stream_event", session_id: session, event } });
const assistant = (id: string, content: unknown[], session = sid) => ({
  event: { type: "assistant", session_id: session, message: { id, content } },
});
const done = (session = sid, ms = 1500, cost = 0.02) => ({
  event: { type: "result", session_id: session, is_error: false, duration_ms: ms, total_cost_usd: cost },
});
/** A reply that streams its text, then finishes it as one block, then ends the turn. */
function reply(msgId: string, text: string, opts: { sleep?: number; session?: string; end?: boolean } = {}): unknown[] {
  const session = opts.session ?? sid;
  const half = Math.floor(text.length / 2);
  return [
    se({ type: "message_start", message: { id: msgId, usage: { output_tokens: 3 } } }, session),
    se({ type: "content_block_start", index: 0, content_block: { type: "text" } }, session),
    se({ type: "content_block_delta", index: 0, delta: { text: text.slice(0, half) } }, session),
    se({ type: "content_block_delta", index: 0, delta: { text: text.slice(half) } }, session),
    se({ type: "message_delta", usage: { output_tokens: 12 } }, session),
    ...(opts.sleep ? [{ run: { command: `sleep ${opts.sleep}` } }] : []),
    assistant(msgId, [{ type: "text", text }], session),
    ...(opts.end === false ? [] : [done(session)]),
  ];
}
const args0 = (launch: Rec) => launch.args as string[];
const flag = (a: string[], name: string) => {
  const at = a.indexOf(name);
  return at >= 0 ? a[at + 1] : undefined;
};
const launches = () => records(script).filter((r) => r.type === "launch");
const messages = () => records(script).filter((r) => r.type === "message");

async function boot(extraPath: string[] = [], extraEnv: Record<string, string> = {}, flags: string[] = [], cwd = work) {
  const env = fakeEnv(script, extraEnv);
  env.PATH = [fakeBin, ...extraPath, ...(process.env.PATH ?? "").split(delimiter)].join(delimiter);
  const server = await startServer(env, flags, cwd);
  servers.push(server);
  return { server, env, token: await tokenOf(server.base) };
}
async function send(base: string, token: string, text: string, card?: string, turn = turnName()) {
  const res = await post(base, token, "/api/chat/send", { text, turn, ...(card === undefined ? {} : { card }) });
  check(res.status === 200, `send ${JSON.stringify(text)}: ${res.status} ${await res.text()}`);
  return turn;
}
const chatRead = async (base: string) => (await (await fetch(`${base}/api/chat`)).json()) as { messages: { speaker: string; kind: string; text: string }[]; open: string[] };
const promptOf = (l: Rec) => flag(args0(l), "--append-system-prompt") as string | undefined;
const normalChat = () => writeScript(script, { chat: { replies: [[assistant("m1", [{ type: "text", text: "ok" }]), done()]] } });

/** Everything of the launch record of one agent's environment, by running env in the agent. */
const envProbe = { run: { command: "env" } };
const envOfRun = (): Record<string, string> => {
  const r = records(script).find((x) => x.type === "run" && x.command === "env");
  if (!r) throw new Error("FAIL: the agent did not run env");
  const out: Record<string, string> = {};
  for (const line of String(r.out).split("\n")) {
    const at = line.indexOf("=");
    if (at > 0) out[line.slice(0, at)] = line.slice(at + 1);
  }
  return out;
};

await run(async () => {
  // ---- build rules and instructions: 10.1, 10.2, 10.5, 26.1, 26.2, 26.3, 26.5 ----
  if (scenario === "10.1" || scenario === "26.2") {
    dropShipped(true);
    card("db", "Tests run against a real database", "how");
    decide("db");
    card("logs", "Use one log per service", "how");
    check(/status: open/.test(ok("show", "logs")), "the log card is not open");
    normalChat();
    const { server, token } = await boot();
    await send(server.base, token, "hello");
    await until(() => launches().length >= 1 && messages().length >= 1, "the chat agent to start");
    const p = promptOf(launches()[0] as Rec);
    check(p !== undefined, `no appended system prompt: ${JSON.stringify(args0(launches()[0] as Rec))}`);
    check(p?.includes(INSTRUCTIONS), "the prompt lacks werk's agent instructions");
    check(p?.indexOf(INSTRUCTIONS) === 0, "the instructions do not come first in the appended text");
    check(!args0(launches()[0] as Rec).includes("--system-prompt"), "the base prompt is replaced");
    check(p?.includes("Tests run against a real database"), `the prompt lacks the decided rule: ${p?.slice(-400)}`);
    check(!p?.includes("Use one log per service"), "the prompt lists the open card");
    if (scenario === "26.2") {
      await until(async () => (await chatRead(server.base)).open.length === 0, "the first turn to end");
      ok("who", "logs", "me");
      ok("add", "logs:opt0", "--kind", "option", "--title", "Other way of logs", "--why_not", "Weighed and lost.");
      ok("link", "logs:opt0", "logs", "--type", "alternative_to");
      ok("accept", "logs:opt0", "--actor", "you");
      ok("kill", "logs", "--form", "manual", "--text", "a test");
      ok("status", "logs", "decided");
      const cleared = await post(server.base, token, "/api/chat/clear", {});
      check(cleared.status === 200, `clear: ${cleared.status} ${await cleared.text()}`);
      await send(server.base, token, "hello again");
      await until(() => launches().length >= 2, "a new chat agent");
      const p2 = promptOf(launches()[1] as Rec);
      check(p2?.includes("Tests run against a real database") && p2?.includes("Use one log per service"), `new prompt lacks a title: ${p2?.slice(-400)}`);
    }
  } else if (scenario === "10.2" || scenario === "26.3") {
    dropShipped(true);
    card("opencard", "An open build rule", "how");
    normalChat();
    const { server, token } = await boot();
    await send(server.base, token, "hello");
    await until(() => launches().length >= 1, "the chat agent to start");
    const p = promptOf(launches()[0] as Rec);
    check(p?.includes(INSTRUCTIONS), "the prompt lacks werk's agent instructions");
    check(!/Build rules of this project/i.test(p ?? ""), "the prompt holds a build-rule section");
    check(!/^- #/m.test(p ?? ""), "the prompt holds a list of titles");
    check(!p?.includes("An open build rule"), "the prompt lists the open card");
  } else if (scenario === "10.5" || scenario === "26.5") {
    // The project's own instruction file holds the shipped text at the same place (the base project does).
    dropShipped(false);
    check(readFileSync(`${work}/server/agent/instructions.md`, "utf8") === readFileSync(`${root}/server/agent/instructions.md`, "utf8"), "setup: the project copy differs");
    card("db", "Tests run against a real database", "how");
    decide("db");
    normalChat();
    const { server, token } = await boot();
    await send(server.base, token, "hello");
    await until(() => launches().length >= 1, "the chat agent to start");
    const a = args0(launches()[0] as Rec);
    const p = promptOf(launches()[0] as Rec) ?? "";
    check(!p.includes(INSTRUCTIONS.slice(0, 200)), "the prompt holds werk's instructions although the project holds them");
    check(a.filter((x) => x === "--append-system-prompt").length === 1, "more than one appended prompt");
    check(p.includes("Tests run against a real database"), `the build-rule title is missing: ${p}`);
    const agents = JSON.parse(flag(a, "--agents") ?? "{}");
    check("test-scope" in agents, `the test-scope subagent is not given: ${JSON.stringify(Object.keys(agents))}`);
  } else if (scenario === "26.1") {
    dropShipped(true);
    normalChat();
    const { server, token } = await boot();
    await send(server.base, token, "hello", "what");
    await until(() => launches().length >= 1, "the chat agent to start");
    const a = args0(launches()[0] as Rec);
    const p = promptOf(launches()[0] as Rec) ?? "";
    check(p.trim() === INSTRUCTIONS, "the appended text is not werk's instruction text");
    check(!a.includes("--system-prompt") && !a.includes("--system-prompt-file"), "the base prompt is replaced, not extended");
    const agents = JSON.parse(flag(a, "--agents") ?? "{}");
    check(JSON.stringify(Object.keys(agents)) === JSON.stringify(["test-scope"]), `subagents: ${JSON.stringify(Object.keys(agents))}`);
    for (const [what, re] of [["an option-building subagent", /option[- ]?(build|generat|maker)/i], ["a prototype command", /prototype/i], ["tickets", /ticket/i], ["a pipeline operation", /pipeline/i]] as const) {
      check(!re.test(p), `the instruction text names ${what}`);
    }
    const names = [...p.matchAll(/`([a-z][a-z-]*)` subagent/g)].map((m) => m[1]);
    check(names.every((x) => x === "test-scope"), `subagent names: ${names}`);
  // ---- the launch: 10.3, 10.4, 26.4 ----
  } else if (scenario === "10.4") {
    dropShipped(true);
    writeScript(script, { chat: { replies: [[envProbe, assistant("m1", [{ type: "text", text: "ok" }]), done()]] } });
    const { server, token } = await boot([], { WERK_TOKEN: "leak-one", WERK_SERVER_TOKEN: "leak-two" });
    // A write needs the token, so the server has one; the agent starts only on a send with it.
    const refused = await post(server.base, undefined, "/api/chat/send", { text: "x", turn: "tx" });
    check(refused.status === 403, `a send without the token: ${refused.status}`);
    check(launches().length === 0, "an agent started without the token");
    await send(server.base, token, "hello");
    await until(() => records(script).some((r) => r.type === "run"), "the agent to run env");
    const env = envOfRun();
    check(env.WERK_AGENT_ROLE === "chat", `role: ${env.WERK_AGENT_ROLE}`);
    check(!("WERK_TOKEN" in env) && !("WERK_SERVER_TOKEN" in env), `a token variable is set: ${Object.keys(env).filter((k) => /^WERK_.*TOKEN/.test(k))}`);
    check(!Object.values(env).some((v) => v.includes(token) || v.includes("leak-")), "a server token is in the agent's environment");
    const first = (env.PATH ?? "").split(delimiter)[0];
    check(first !== undefined && realpathSync(first) === realpathSync(`${root}/server/agent/launcher`), `first PATH folder: ${first}`);
    check(existsSync(`${first}/werk`), "the launcher folder holds no werk");
  } else if (scenario === "26.4") {
    dropShipped(true);
    const decoy = join(dir, "decoy");
    mkdirSync(decoy);
    writeFileSync(join(decoy, "werk"), `#!/bin/sh\necho decoy >> ${dir}/decoy.log\necho DECOY-WERK\nexit 3\n`);
    chmodSync(join(decoy, "werk"), 0o755);
    writeScript(script, {
      chat: {
        replies: [
          [
            envProbe,
            { run: { command: "command -v werk" } },
            { run: { command: 'werk say what "Retries stay at three"' } },
            assistant("m1", [{ type: "text", text: "noted" }]),
            done(),
          ],
        ],
      },
    });
    const { server, token } = await boot([decoy], { WERK_TOKEN: "leak-one" });
    await send(server.base, token, "write the note");
    await until(() => records(script).filter((r) => r.type === "run").length >= 3, "the agent's runs");
    const runs = records(script).filter((r) => r.type === "run");
    const say = runs.find((r) => String(r.command).startsWith("werk say"));
    check(say?.code === 0, `werk say: ${JSON.stringify(say)}`);
    const shown = ok("show", "what");
    check(shown.includes("Retries stay at three"), `the note is not on the what card: ${shown}`);
    const env = envOfRun();
    check(env.WERK_AGENT_ROLE === "chat", `role: ${env.WERK_AGENT_ROLE}`);
    check(!Object.keys(env).some((k) => /^WERK_.*TOKEN/.test(k)) && !Object.values(env).some((v) => v.includes(token) || v.includes("leak-")), "a token reached the agent");
    const found = String(runs.find((r) => r.command === "command -v werk")?.out).trim();
    check(realpathSync(found) === realpathSync(`${root}/server/agent/launcher/werk`), `the werk that ran: ${found}`);
    check(!existsSync(`${dir}/decoy.log`), "the other werk on the path ran");
  } else if (scenario === "10.3") {
    // The server runs from this folder, a copy of the checkout, so the test may edit the code that it runs.
    dropShipped(false);
    const decoy = join(dir, "decoy");
    mkdirSync(decoy);
    writeFileSync(join(decoy, "werk"), `#!/bin/sh\necho decoy >> ${dir}/decoy.log\necho DECOY-WERK\nexit 3\n`);
    chmodSync(join(decoy, "werk"), 0o755);
    mkdirSync(`${work}/sub/deeper`, { recursive: true });
    const show = { run: { command: "cd sub/deeper && werk show what" } };
    writeScript(script, {
      chat: { replies: [[show, assistant("m1", [{ type: "text", text: "one" }]), done()], [show, assistant("m2", [{ type: "text", text: "two" }]), done()]] },
    });
    const copyMain = `${work}/server/cli/main.ts`;
    check(existsSync(copyMain), "the copy of the checkout has no command line");
    const env = fakeEnv(script);
    env.PATH = [fakeBin, decoy, ...(process.env.PATH ?? "").split(delimiter)].join(delimiter);
    const port = await (await import("./b_common")).freePort();
    const proc = Bun.spawn([process.execPath, copyMain, "serve", "--dev", "--port", String(port)], { cwd: work, stdout: "pipe", stderr: "pipe", env });
    servers.push({ port, base: `http://127.0.0.1:${port}`, proc, async stop() { proc.kill("SIGTERM"); await Promise.race([proc.exited, Bun.sleep(5000)]); try { proc.kill("SIGKILL"); } catch {} } });
    const base = `http://127.0.0.1:${port}`;
    await until(async () => { try { return (await fetch(`${base}/api/status`)).ok; } catch { return false; } }, "the server to start");
    const token = await tokenOf(base);
    await send(base, token, "show what");
    const shows = () => records(script).filter((r) => r.type === "run");
    await until(() => shows().length >= 1, "the first werk show");
    const first = shows()[0] as Rec;
    check(first.code === 0 && /^#what /.test(String(first.out)), `first answer: ${JSON.stringify(first)}`);
    check(!String(first.out).includes("DECOY"), "the other werk answered");
    check(/^rollup: /m.test(String(first.out)), `first answer has no rollup line: ${first.out}`);
    await until(async () => (await chatRead(base)).open.length === 0, "the first turn to end");
    // The person edits the checkout.
    const file = `${work}/server/cli/verbs/show.ts`;
    const src = readFileSync(file, "utf8");
    const needle = "lines.push(`rollup: ${formatRollup(rollup(map, node.id))}`);";
    check(src.includes(needle), "the show verb changed shape: the edit does not apply");
    writeFileSync(file, src.replace(needle, "lines.push(`rollup EDITED: ${formatRollup(rollup(map, node.id))}`);"));
    await send(base, token, "show what again");
    await until(() => shows().length >= 2, "the second werk show");
    const second = shows()[1] as Rec;
    check(/^rollup EDITED: /m.test(String(second.out)), `the agent did not run the edited code: ${JSON.stringify(second)}`);
    check(!existsSync(`${dir}/decoy.log`), "the other werk on the path ran");
  // ---- the stream: 21.1 to 21.5 ----
  } else if (scenario === "21.1") {
    dropShipped(true);
    card("retry", "Checkout retries");
    writeScript(script, {
      chat: { replies: [reply("m1", "Three tries it is", { sleep: 3 }), reply("m2", "Each try is logged")] },
    });
    const { server } = await boot();
    const live = liveEvents(server.base);
    await live.ready;
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
      await page.goto(`${server.base}/v/map/retry`);
      const composer = page.getByRole("textbox", { name: "Message" });
      await composer.waitFor();
      await composer.fill("Make it three tries");
      await composer.press("Enter");
      const seen = new Set<string>();
      await page.waitForFunction(() => /(thinking|running a tool|writing) · \d+s · \d+ tokens/.test(document.querySelector('[data-part="state"]')?.textContent ?? ""), null, { timeout: 10000 }).catch(() => {});
      seen.add((await page.locator('[data-part="state"]').innerText()).trim());
      check([...seen].some((t) => /^(thinking|running a tool|writing) · \d+s · \d+ tokens$/.test(t)), `status row while the turn runs: ${[...seen]}`);
      await until(() => live.events.filter((e) => e.kind === "chat-turn-end").length >= 1, "the first turn end");
      await composer.fill("And log each try");
      await composer.press("Enter");
      await until(() => live.events.filter((e) => e.kind === "chat-turn-end").length >= 2, "the second turn end");
    } finally {
      await browser.close();
    }
    live.close();
    const ev = live.events.filter((e) => e.kind.startsWith("chat-") && !["chat-settings", "chat-commands"].includes(e.kind));
    const starts = ev.filter((e) => e.kind === "chat-turn-start");
    const ends = ev.filter((e) => e.kind === "chat-turn-end");
    check(starts.length === 2 && ends.length === 2, `turn starts ${starts.length}, ends ${ends.length}`);
    const [t1, t2] = [starts[0]?.data.turn, starts[1]?.data.turn];
    check(t1 && t2 && t1 !== t2, `turn names: ${t1} ${t2}`);
    const iEnd1 = ev.indexOf(ends[0] as LiveEvent);
    const iStart2 = ev.indexOf(starts[1] as LiveEvent);
    check(iEnd1 < iStart2, "the second turn started before the first ended");
    for (const e of ev.slice(0, iEnd1 + 1)) check(e.data.turn === t1, `a part of turn 1 names ${e.data.turn}: ${e.raw}`);
    for (const e of ev.slice(iStart2)) check(e.data.turn === t2, `a part of turn 2 names ${e.data.turn}: ${e.raw}`);
    for (const e of ends) check(e.data.durationMs > 0 && typeof e.data.costUsd === "number" && e.data.costUsd > 0, `turn end: ${e.raw}`);
    for (const [turn, msg, text] of [[t1, "m1", "Three tries it is"], [t2, "m2", "Each try is logged"]] as const) {
      const mine = ev.filter((e) => e.data.turn === turn);
      const tokens = mine.filter((e) => e.kind === "chat-token");
      const block = mine.find((e) => e.kind === "chat-block" && e.data.block === "text");
      check(tokens.length >= 1 && block !== undefined, `turn ${turn}: tokens ${tokens.length}, block ${block?.raw}`);
      check(tokens.map((e) => e.data.text).join("") === text && block?.data.text === text, `turn ${turn} text`);
      check(tokens.every((e) => e.data.id === block?.data.id) && String(block?.data.id).startsWith(msg), `ids: ${tokens.map((e) => e.data.id)} vs ${block?.data.id}`);
      check(mine.indexOf(block as LiveEvent) > mine.indexOf(tokens[tokens.length - 1] as LiveEvent), "the finished block came before the tokens");
    }
    const status = ev.filter((e) => e.kind === "chat-status");
    check(status.length >= 1 && status.every((e) => ["thinking", "tool", "writing"].includes(e.data.state) && typeof e.data.seconds === "number" && typeof e.data.tokens === "number"), `status events: ${JSON.stringify(status.map((e) => e.data))}`);
    check(messages()[0]?.text.includes("#retry") && messages()[0]?.text.includes("Make it three tries"), "the agent did not hear the open card with the message");
  } else if (scenario === "21.2") {
    dropShipped(true);
    writeScript(script, {
      chat: {
        replies: [
          [...reply("mA1", "Part one of A", { end: false }), { run: { command: "sleep 2" } }, assistant("mA2", [{ type: "text", text: "Part two of A" }]), done()],
          [assistant("mB1", [{ type: "text", text: "Reply to B" }]), done(sid, 900, 0.01), assistant("mL1", [{ type: "text", text: "A late part" }])],
        ],
      },
    });
    const { server, token } = await boot();
    const live = liveEvents(server.base);
    await live.ready;
    const A = await send(server.base, token, "Summarise the open cards");
    await until(() => live.events.some((e) => e.kind === "chat-block" && e.data.text === "Part one of A"), "the first part of reply A");
    check(!live.events.some((e) => e.kind === "chat-turn-end"), "reply A ended already");
    const B = await send(server.base, token, "Also list the ghosts");
    await until(() => live.events.some((e) => e.kind === "chat-block" && e.data.text === "A late part"), "the late part");
    await Bun.sleep(300);
    live.close();
    const ev = live.events.filter((e) => e.kind.startsWith("chat-") && !["chat-settings", "chat-commands"].includes(e.kind));
    const idx = (pred: (e: LiveEvent) => boolean) => ev.findIndex(pred);
    const endA = idx((e) => e.kind === "chat-turn-end" && e.data.turn === A);
    const startB = idx((e) => e.kind === "chat-turn-start" && e.data.turn === B);
    check(endA >= 0 && startB >= 0, `end of A ${endA}, start of B ${startB}`);
    check(startB > endA, "the start of turn B came before the end of turn A");
    const partTwo = ev.find((e) => e.kind === "chat-block" && e.data.text === "Part two of A");
    check(partTwo?.data.turn === A, `part two of reply A names ${partTwo?.data.turn}`);
    for (const e of ev.slice(0, endA + 1)) check(e.data.turn === A, `an event before the end of A names ${e.data.turn}: ${e.raw}`);
    const replyB = ev.find((e) => e.kind === "chat-block" && e.data.text === "Reply to B");
    check(replyB?.data.turn === B, `reply B names ${replyB?.data.turn}`);
    check(!ev.some((e) => e.data.turn === B && /Part (one|two) of A/.test(String(e.data.text ?? ""))), "a part of reply A appears under B");
    const late = ev.find((e) => e.kind === "chat-block" && e.data.text === "A late part");
    check(late !== undefined && late.data.turn !== A && late.data.turn !== B, `the late part names ${late?.data.turn}`);
    check(/^srv-/.test(String(late?.data.turn)), `the server did not name the turn: ${late?.data.turn}`);
    check(ev.some((e) => e.kind === "chat-turn-start" && e.data.turn === late?.data.turn), "no turn start for the turn that the server named");
  } else if (scenario === "21.3") {
    dropShipped(true);
    card("retry", "Checkout retries");
    card("retry-child", "Retry only on a network error", "retry");
    const home = { crash: true } as const;
    writeScript(script, {
      chat: {
        replies: [
          [assistant("m1", [{ type: "text", text: "one" }]), done()],
          [assistant("m2", [{ type: "text", text: "two" }]), done(), home],
          [assistant("m3", [{ type: "text", text: "three" }]), done()],
        ],
      },
    });
    const { server, token } = await boot();
    const settle = async () => until(async () => (await chatRead(server.base)).open.length === 0, "the turn to end");
    await send(server.base, token, "Make it three tries", "retry");
    await settle();
    await send(server.base, token, "And log each try", "retry");
    await settle();
    await until(async () => (await (await fetch(`${server.base}/api/chat`)).json()).dead !== undefined, "the agent to exit");
    await send(server.base, token, "Why did it stop?", "retry");
    await until(() => messages().length >= 3, "the third message");
    const m = () => messages().map((r) => String(r.text));
    check(m()[0]?.includes("[the map is now at #retry — Checkout retries]"), `first message: ${m()[0]}`);
    check(/status: open/.test(m()[0] ?? "") && /why: Why of retry\./.test(m()[0] ?? "") && /children: #retry-child "Retry only on a network error"/.test(m()[0] ?? ""), `the whole card block: ${m()[0]}`);
    check(m()[0]?.includes("Make it three tries"), "first message lacks the words");
    check(m()[1]?.startsWith("[still on #retry — Checkout retries]\n"), `second message: ${m()[1]}`);
    check(!/status:|why:|children:/.test(m()[1] ?? ""), `the second message holds the card block: ${m()[1]}`);
    check(m()[1]?.includes("And log each try"), "second message lacks the words");
    check(messages()[2]?.launch === 2 && launches().length === 2, `third message went to launch ${messages()[2]?.launch}`);
    check(m()[2]?.includes("[the map is now at #retry — Checkout retries]") && /children: #retry-child/.test(m()[2] ?? ""), `third message: ${m()[2]}`);
    check(m()[2]?.includes("Why did it stop?"), "third message lacks the words");
    await settle();
    await send(server.base, token, "What is on the whole map?");
    await until(() => messages().length >= 4, "the home message");
    check(/\[the map is now at #what — /.test(m()[3] ?? ""), `home message: ${m()[3]}`);
    await settle().catch(() => {});
    await until(async () => (await chatRead(server.base)).open.length === 0 || launches().length >= 3, "the turn to end", 8000).catch(() => {});
    await send(server.base, token, "Look at the ghost card", "no-such-card");
    await until(() => messages().length >= 5, "the message about a missing card");
    check(m()[4]?.includes("#no-such-card") && /the map holds no card with this id/.test(m()[4] ?? ""), `missing card message: ${m()[4]}`);
    check(m()[4]?.includes("Look at the ghost card"), "the words did not reach the agent");
  } else if (scenario === "21.4") {
    dropShipped(true);
    card("retry", "Checkout retries");
    const toolUse = assistant("m1", [{ type: "tool_use", id: "tu1", name: "Bash", input: { command: "ls" } }]);
    const toolResult = { event: { type: "user", session_id: sid, message: { role: "user", content: [{ type: "tool_result", tool_use_id: "tu1", content: "file-listing" }] } } };
    const first = [
      { event: { type: "system", subtype: "init", session_id: sid, slash_commands: [] } },
      se({ type: "message_start", message: { id: "m0", usage: { output_tokens: 2 } } }),
      se({ type: "content_block_start", index: 0, content_block: { type: "text" } }),
      se({ type: "content_block_delta", index: 0, delta: { text: "I will set three" } }),
      assistant("m0", [{ type: "text", text: "I will set three tries" }]),
      toolUse,
      toolResult,
      done(),
    ];
    writeScript(script, { chat: { replies: [first, [assistant("m5", [{ type: "text", text: "next" }]), done()], [assistant("m6", [{ type: "text", text: "after new" }]), done()]] } });
    let { server, token } = await boot();
    const settle = async (base: string) => until(async () => (await chatRead(base)).open.length === 0, "the turn to end");
    await send(server.base, token, "Make it three tries", "retry");
    await settle(server.base);
    const read = await chatRead(server.base);
    const texts = read.messages.map((m) => `${m.speaker}:${m.kind}:${m.text}`);
    check(texts.some((t) => t === "person:spoken:Make it three tries"), `the person's message is not read: ${texts}`);
    check(texts.some((t) => t === "agent:spoken:I will set three tries"), `the agent's reply is not read: ${texts}`);
    const logPath = `${work}/.werk/chat/chat.jsonl`;
    const lines = () => readFileSync(logPath, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Rec);
    const got = lines();
    check(got.length === 5, `the log holds ${got.length} lines: ${JSON.stringify(got.map((l) => [l.speaker, l.kind]))}`);
    const kinds = got.map((l) => `${l.speaker}:${l.kind}`);
    check(JSON.stringify(kinds) === JSON.stringify(["person:tooling", "person:spoken", "agent:spoken", "agent:tool call", "agent:tool result"]), `kinds: ${kinds}`);
    check(String(got[0]?.text).includes("#retry"), "the open-card line does not name the card");
    check(got.every((l) => l.session === sid), `sessions: ${got.map((l) => l.session)}`);
    check(String(got[3]?.text).includes("Bash") && String(got[4]?.text) === "file-listing", "tool lines");
    // A restart resumes the stored session.
    await server.stop();
    ({ server, token } = await boot());
    await send(server.base, token, "And log each try", "retry");
    await until(() => launches().length >= 2, "the second agent");
    check(flag(args0(launches()[0] as Rec), "--resume") === undefined, "the first agent resumed a session");
    check(flag(args0(launches()[1] as Rec), "--resume") === sid, `the restarted agent: ${JSON.stringify(args0(launches()[1] as Rec))}`);
    await settle(server.base);
    // A restart with the new flag resumes nothing.
    await server.stop();
    ({ server, token } = await boot([], {}, ["--new"]));
    await send(server.base, token, "Start over", "retry");
    await until(() => launches().length >= 3, "the third agent");
    check(args0(launches()[2] as Rec).includes("--resume") === false, `the agent after --new: ${JSON.stringify(args0(launches()[2] as Rec))}`);
  } else if (scenario === "21.5") {
    dropShipped(true);
    card("retry", "Checkout retries");
    mkdirSync(`${work}/.werk/chat`, { recursive: true });
    writeFileSync(`${work}/.werk/chat/chat.session`, "stale-session\n");
    const binDir = `${here}/b-bin`;
    const env = fakeEnv(script, { WERK_B_DIR: dir });
    env.PATH = [binDir, ...(process.env.PATH ?? "").split(delimiter)].join(delimiter);
    const server = await startServer(env);
    servers.push(server);
    const token = await tokenOf(server.base);
    const rec = () => (existsSync(`${dir}/launches.jsonl`) ? readFileSync(`${dir}/launches.jsonl`, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Rec) : []);
    await send(server.base, token, "Carry on", "retry");
    await until(() => rec().some((r) => r.type === "message"), "the message on a new agent");
    const ls = rec().filter((r) => r.type === "launch");
    check(ls.length === 2, `launches: ${ls.length}`);
    check(flag(ls[0]?.args, "--resume") === "stale-session", "the first agent did not resume the stored session");
    check(!ls[1]?.args.includes("--resume"), `the new agent resumes a session: ${JSON.stringify(ls[1]?.args)}`);
    const msgs = rec().filter((r) => r.type === "message");
    check(msgs.length === 1 && String(msgs[0]?.text).includes("Carry on"), `messages: ${JSON.stringify(msgs)}`);
    await until(async () => (await chatRead(server.base)).open.length === 0, "the turn to end");
    const sessionFile = `${work}/.werk/chat/chat.session`;
    check(!existsSync(sessionFile) || readFileSync(sessionFile, "utf8").trim() !== "stale-session", "the stored session id was not cleared");
    const read = await chatRead(server.base);
    check(read.messages.filter((m) => m.speaker === "agent" && m.kind === "spoken").length === 1, `agent replies: ${JSON.stringify(read.messages)}`);
    check(read.messages.filter((m) => m.speaker === "person" && m.text === "Carry on").length === 1, "the person's message is not shown once");
    // Without the token the send is refused and nothing changes.
    const snap = () => [".werk/log.jsonl", ".werk/chat/chat.jsonl", ".werk/chat/chat.session"].map((f) => (existsSync(`${work}/${f}`) ? readFileSync(`${work}/${f}`, "utf8") : "")).join("\u0000");
    const before = snap();
    const nLaunch = rec().filter((r) => r.type === "launch").length;
    const nMsg = rec().filter((r) => r.type === "message").length;
    const refused = await post(server.base, undefined, "/api/chat/send", { text: "From a page", turn: "t-page", card: "retry" });
    check(refused.status === 403, `a send without the token: ${refused.status}`);
    const wrong = await post(server.base, "not-the-token", "/api/chat/send", { text: "From a page", turn: "t-page2" });
    check(wrong.status === 403, `a send with a wrong token: ${wrong.status}`);
    await Bun.sleep(500);
    check(rec().filter((r) => r.type === "launch").length === nLaunch && rec().filter((r) => r.type === "message").length === nMsg, "an agent started or heard a message");
    check(snap() === before, "the map or the chat log changed");
    for (const bad of ["not plain!", "has space", "x".repeat(41), "srv-1", ""]) {
      const r = await post(server.base, token, "/api/chat/send", { text: "x", turn: bad });
      check(r.status >= 400 && r.status < 500, `a turn name ${JSON.stringify(bad)} was accepted: ${r.status}`);
    }
    await Bun.sleep(300);
    check(rec().filter((r) => r.type === "message").length === nMsg, "a refused turn reached the agent");
  } else throw new Error(`unknown scenario ${scenario}`);
}, cleanup);
