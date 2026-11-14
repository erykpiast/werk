import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { noStore } from "../../test/no-store";
import { freshProject } from "../../test/project";
import { foldLog } from "../map/fold";
import { routes } from "../routes/router";
import { makeHandler } from "../serve/handler";
import { type Live, startLive } from "../serve/live";
import { TOKEN_HEADER } from "../serve/trust";
import { type Chat, makeChat } from "./chat";
import { chatPaths, readSession, writeSession } from "./chat-store";

const project = freshProject();
let scriptDir: string;
let scriptPath: string;
const closers: (() => void)[] = [];

beforeEach(() => {
  scriptDir = mkdtempSync(join(tmpdir(), "werk-chat-script-"));
  scriptPath = join(scriptDir, "script.json");
  process.env.WERK_AGENT_SCRIPT = scriptPath;
});
afterEach(() => {
  for (const close of closers.splice(0)) close();
  delete process.env.WERK_AGENT_SCRIPT;
  rmSync(scriptDir, { recursive: true, force: true });
});

// A step of the fake's script, shaped like the output of Claude Code.
const init = (session = "sess-1") => ({
  event: { type: "system", subtype: "init", session_id: session },
});
let counter = 0;
const text = (words: string, session = "sess-1") => ({
  event: {
    type: "assistant",
    session_id: session,
    message: { id: `m${++counter}`, content: [{ type: "text", text: words }] },
  },
});
const tool = (id: string) => ({
  event: {
    type: "assistant",
    message: {
      id: `m${++counter}`,
      content: [{ type: "tool_use", id, name: "Bash", input: { command: "ls" } }],
    },
  },
});
const toolResult = (id: string) => ({
  event: {
    type: "user",
    message: { content: [{ type: "tool_result", tool_use_id: id, content: "out" }] },
  },
});
const done = {
  event: { type: "result", is_error: false, duration_ms: 1500, total_cost_usd: 0.02 },
};
const noSession = {
  event: {
    type: "result",
    is_error: true,
    errors: ["No conversation found with session ID: gone"],
  },
};

function script(replies: unknown[][]) {
  writeFileSync(scriptPath, JSON.stringify({ roles: { chat: { replies } } }));
}

type Seen = { kind: string; data: Record<string, unknown> };

function start(
  flags: { fresh?: boolean; allow?: string; env?: Record<string, string | undefined> } = {},
) {
  const seen: Seen[] = [];
  const chat = makeChat({
    mapDir: join(project.dir, ".werk"),
    send: (kind, data) => seen.push({ kind, data: JSON.parse(data ?? "{}") }),
    ...flags,
  });
  closers.push(() => chat.close());
  return { chat, seen };
}

async function until(probe: () => boolean, ms = 8000) {
  const end = Date.now() + ms;
  while (!probe()) {
    if (Date.now() > end) throw new Error("timed out");
    await Bun.sleep(20);
  }
}

const ended = (seen: Seen[], n: number) => () =>
  seen.filter((e) => e.kind === "chat-turn-end").length >= n;

const records = () =>
  existsSync(`${scriptPath}.launches.jsonl`)
    ? readFileSync(`${scriptPath}.launches.jsonl`, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l))
    : [];
const launches = () => records().filter((r) => r.type === "launch");
const messages = () => records().filter((r) => r.type === "message");
const logLines = () => {
  const path = chatPaths(join(project.dir, ".werk"), "chat").log;
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l));
};

function send(chat: Chat, words: string, turn: string, card?: string) {
  const result = chat.send({ text: words, turn, card });
  expect(result).toEqual({ ok: true });
}

describe("the chat log records what sent a message", () => {
  test("a button's message is logged with button true, and a typed one with button false", async () => {
    script([[init(), done], [done]]);
    const { chat, seen } = start();
    expect(chat.send({ text: "typed", turn: "t1" })).toEqual({ ok: true });
    await until(ended(seen, 1));
    expect(chat.send({ text: "go, 2", turn: "t2", button: true })).toEqual({ ok: true });
    await until(ended(seen, 2));
    const spoken = logLines().filter((l) => l.speaker === "person" && l.kind === "spoken");
    expect(spoken.map((l) => [l.text, l.button])).toEqual([
      ["typed", false],
      ["go, 2", true],
    ]);
  });
});

describe("the command list", () => {
  const commandsInit = (names: string[]) => ({
    event: { type: "system", subtype: "init", session_id: "sess-1", slash_commands: names },
  });

  test("is empty before an agent starts, keeps the names of a start, and each start replaces them", async () => {
    script([[commandsInit(["review", "/compact"]), done], [done]]);
    const { chat, seen } = start();
    expect(chat.commands()).toEqual([]);
    send(chat, "first", "t1");
    await until(ended(seen, 1));
    expect(chat.commands()).toEqual(["review", "compact"]);
    expect(chat.configure({ effort: "low" })).toEqual({ ok: true });
    script([[commandsInit([]), done]]);
    await until(() => launches().length >= 2);
    send(chat, "second", "t2");
    await until(ended(seen, 2));
    expect(chat.commands()).toEqual([]);
  });
});

describe("turns on the live channel", () => {
  test("two sends make two turns in order, and every part names its turn", async () => {
    script([
      [init(), text("one"), done],
      [text("two"), done],
    ]);
    const { chat, seen } = start();
    send(chat, "first", "t1");
    await until(ended(seen, 1));
    send(chat, "second", "t2");
    await until(ended(seen, 2));
    const flow = seen.map((e) => `${e.kind}:${e.data.turn}`);
    expect(flow.filter((f) => !f.startsWith("chat-status"))).toEqual([
      "chat-turn-start:t1",
      "chat-block:t1",
      "chat-turn-end:t1",
      "chat-turn-start:t2",
      "chat-block:t2",
      "chat-turn-end:t2",
    ]);
    const end = seen.find((e) => e.kind === "chat-turn-end");
    expect(end?.data).toMatchObject({ durationMs: 1500, costUsd: 0.02, conversation: "chat" });
    expect(seen.find((e) => e.kind === "chat-block")?.data).toMatchObject({
      block: "text",
      text: "one",
    });
  });

  test("a second message sent while the first reply runs waits until all of reply one is out", async () => {
    script([
      [init(), text("a1"), text("a2"), text("a3"), done],
      [text("b1"), done],
    ]);
    const { chat, seen } = start();
    send(chat, "first", "t1");
    send(chat, "second", "t2");
    expect(chat.read().open).toEqual(["t1", "t2"]);
    await until(ended(seen, 2));
    const flow = seen
      .filter((e) => !e.kind.endsWith("status"))
      .map((e) => `${e.kind}:${e.data.turn}`);
    expect(flow).toEqual([
      "chat-turn-start:t1",
      "chat-block:t1",
      "chat-block:t1",
      "chat-block:t1",
      "chat-turn-end:t1",
      "chat-turn-start:t2",
      "chat-block:t2",
      "chat-turn-end:t2",
    ]);
    expect(messages()).toHaveLength(2);
  });

  test("a part with no open turn opens a turn that the server names", async () => {
    script([[init(), text("one"), done, text("on its own"), done]]);
    const { chat, seen } = start();
    send(chat, "first", "t1");
    await until(ended(seen, 2));
    const starts = seen.filter((e) => e.kind === "chat-turn-start").map((e) => e.data.turn);
    expect(starts[0]).toBe("t1");
    expect(starts[1]).toMatch(/^srv-/);
    const own = seen.filter((e) => e.data.turn === starts[1]).map((e) => e.kind);
    expect(own).toEqual(["chat-turn-start", "chat-block", "chat-turn-end"]);
  });

  test("the status names the state, the seconds and the tokens, and streamed tokens are sent", async () => {
    const stream = (event: unknown) => ({ event: { type: "stream_event", event } });
    script([
      [
        init(),
        stream({ type: "message_start", message: { id: "ms", usage: { output_tokens: 2 } } }),
        stream({ type: "content_block_start", index: 0, content_block: { type: "text" } }),
        stream({ type: "content_block_delta", index: 0, delta: { text: "Hel" } }),
        stream({ type: "message_delta", usage: { output_tokens: 7 } }),
        done,
      ],
    ]);
    const { chat, seen } = start();
    send(chat, "go", "t1");
    await until(ended(seen, 1));
    expect(seen.find((e) => e.kind === "chat-token")?.data).toMatchObject({
      turn: "t1",
      id: "ms:0",
      text: "Hel",
    });
    const statuses = seen.filter((e) => e.kind === "chat-status").map((e) => e.data);
    expect(statuses.some((s) => s.state === "writing" && s.turn === "t1")).toBe(true);
    expect(statuses.at(-1)).toMatchObject({ turn: "t1", tokens: 7, seconds: expect.any(Number) });
  });

  test("a message that is not valid is refused, and a name that is open is refused", () => {
    script([[init(), done]]);
    const { chat } = start();
    const bad = [
      { text: "", turn: "t1" },
      { text: "x", turn: "has space" },
      { text: "x", turn: "srv-1" },
      { text: "x", turn: "t1", card: 5 },
    ];
    for (const input of bad) expect(chat.send(input).ok).toBe(false);
    expect(chat.read().open).toEqual([]);
    expect(chat.send({ text: "x", turn: "t1" }).ok).toBe(true);
    expect(chat.send({ text: "y", turn: "t1" })).toEqual({
      ok: false,
      error: "a turn named t1 is still open",
    });
  });
});

describe("the open card", () => {
  test("a turn starts with the block, then the reminder, then the block again for a new agent", async () => {
    project.run([
      "add",
      "retry",
      "--title",
      "Checkout retries",
      "--why",
      "A retry may work.",
      "--parent",
      "what",
      "--status",
      "open",
      "--who",
      "you",
    ]);
    script([
      [init(), done],
      [text("two"), done, { crash: true }],
    ]);
    const { chat, seen } = start();
    send(chat, "Make it three tries", "t1", "retry");
    await until(ended(seen, 1));
    send(chat, "And log each try", "t2", "retry");
    await until(ended(seen, 2));
    // The scripted crash after reply two ends the first agent; wait until its exit is seen.
    await until(() => chat.read().dead !== undefined);
    send(chat, "Why did it stop?", "t3", "retry");
    await until(() => launches().length === 2);
    const sent = messages();
    expect(
      sent[0].text.startsWith("[the map is now at #retry — Checkout retries]\nkind: card"),
    ).toBe(true);
    expect(sent[0].text.endsWith("\n\nMake it three tries")).toBe(true);
    expect(
      sent[1].text.startsWith("[still on #retry — Checkout retries]\n\nAnd log each try"),
    ).toBe(true);
    expect(sent[2].text.startsWith("[the map is now at #retry — Checkout retries]")).toBe(true);
    expect([sent[0].launch, sent[1].launch, sent[2].launch]).toEqual([1, 1, 2]);
  });

  test("a message with no card names the home card, and a missing card is named as missing", async () => {
    script([
      [init(), done],
      [text("two"), done],
    ]);
    const { chat, seen } = start();
    send(chat, "from the tree", "t1");
    await until(ended(seen, 1));
    send(chat, "from nowhere", "t2", "no-such-card");
    await until(ended(seen, 2));
    expect(messages()[0].text.startsWith("[the map is now at #what — ")).toBe(true);
    expect(
      messages()[1].text.startsWith(
        "[the map is now at #no-such-card — the map holds no card with this id]",
      ),
    ).toBe(true);
  });
});

describe("the chat log", () => {
  test("holds the person line, the agent text and the tool lines with the session of the agent", async () => {
    script([[init("sess-9"), text("hello", "sess-9"), tool("tu1"), toolResult("tu1"), done]]);
    const { chat, seen } = start();
    send(chat, "hi there", "t1");
    await until(ended(seen, 1));
    const lines = logLines();
    expect(lines.map((l) => [l.speaker, l.kind, l.session])).toEqual([
      ["person", "tooling", "sess-9"],
      ["person", "spoken", "sess-9"],
      ["agent", "spoken", "sess-9"],
      ["agent", "tool call", "sess-9"],
      ["agent", "tool result", "sess-9"],
    ]);
    expect(lines[1].text).toBe("hi there");
    expect(lines[3].text).toBe('Bash {"command":"ls"}');
    expect(lines[4].text).toBe("out");
    expect(chat.read().messages.map((m) => m.kind)).toEqual([
      "spoken",
      "spoken",
      "tool call",
      "tool result",
    ]);
  });
});

describe("a restart", () => {
  test("resumes the stored session, and starts fresh with the new flag", async () => {
    script([[init("sess-1"), done]]);
    const first = start();
    send(first.chat, "one", "t1");
    await until(ended(first.seen, 1));
    first.chat.close();
    expect(launches()[0].args).not.toContain("--resume");

    const second = start();
    send(second.chat, "two", "t1");
    await until(ended(second.seen, 1));
    second.chat.close();
    const resume = launches()[1].args;
    expect(resume[resume.indexOf("--resume") + 1]).toBe("sess-1");

    const third = start({ fresh: true });
    send(third.chat, "three", "t1");
    await until(ended(third.seen, 1));
    expect(launches()[2].args).not.toContain("--resume");
  });

  test("the launch carries auto mode, the allowlist narrowed by the allow flag and the role", async () => {
    script([[init(), done]]);
    const { chat, seen } = start({ allow: "Read,Edit" });
    send(chat, "go", "t1");
    await until(ended(seen, 1));
    const args = launches()[0].args as string[];
    expect(args[args.indexOf("--permission-mode") + 1]).toBe("auto");
    expect(args[args.indexOf("--allowedTools") + 1]).toBe("Read,Edit");
    expect(args).toContain("--include-partial-messages");
    expect(launches()[0].role).toBe("chat");
  });
});

describe("a session that no longer exists", () => {
  test("clears the stored id and sends the waiting message again on a new session", async () => {
    const paths = chatPaths(join(project.dir, ".werk"), "chat");
    script([[noSession, { crash: true }]]);
    const { chat, seen } = start();
    // Store a session by hand, as an earlier run left it.
    writeSession(paths, "gone");
    send(chat, "Make it three tries", "t1");
    await until(() => launches().length === 2);
    const [resumed, fresh] = launches();
    expect(resumed.args).toContain("--resume");
    expect(fresh.args).not.toContain("--resume");
    expect(existsSync(paths.session)).toBe(false);
    await until(ended(seen, 1));
    const sent = messages();
    expect(sent.map((m) => m.launch)).toEqual([1, 2]);
    expect(sent[1].text).toBe(sent[0].text);
    expect(sent[1].text.endsWith("Make it three tries")).toBe(true);
    // The error result was not a finished turn: only the second agent's exit ended it.
    expect(seen.filter((e) => e.kind === "chat-turn-end")).toHaveLength(1);
  });

  test("any other early exit leaves the stored id alone and ends the open turns with the error", async () => {
    const paths = chatPaths(join(project.dir, ".werk"), "chat");
    script([
      [{ event: { type: "result", is_error: true, errors: ["login required"] } }, { crash: true }],
    ]);
    const { chat, seen } = start();
    writeSession(paths, "keep-me");
    send(chat, "one", "t1");
    send(chat, "two", "t2");
    await until(ended(seen, 2));
    expect(launches()).toHaveLength(1);
    expect(readFileSync(paths.session, "utf8").trim()).toBe("keep-me");
    const ends = seen.filter((e) => e.kind === "chat-turn-end");
    expect(ends.map((e) => [e.data.turn, e.data.error])).toEqual([
      ["t1", "login required"],
      ["t2", "login required"],
    ]);
    expect(chat.read().open).toEqual([]);
    // A new message starts a new agent; the waiting message was not sent again by itself.
    expect(messages()).toHaveLength(1);
  });
});

describe("an agent that exits on its own", () => {
  test("an early exit with an unknown error is retried once on the same session", async () => {
    const paths = chatPaths(join(project.dir, ".werk"), "chat");
    script([[{ stderr: "boom: something odd" }, { crash: true }]]);
    const { chat, seen } = start();
    writeSession(paths, "keep-me");
    send(chat, "one", "t1");
    await until(ended(seen, 1));
    await Bun.sleep(300);
    expect(launches()).toHaveLength(2);
    for (const launch of launches()) {
      expect(launch.args[launch.args.indexOf("--resume") + 1]).toBe("keep-me");
    }
    expect(seen.filter((e) => e.kind === "chat-turn-end")).toHaveLength(1);
    expect(chat.read().dead).toBe("boom: something odd");
  });

  test("an early exit with a login error is not retried", async () => {
    script([[{ stderr: "Not logged in. Please run /login" }, { crash: true }]]);
    const { chat, seen } = start();
    send(chat, "one", "t1");
    await until(ended(seen, 1));
    await Bun.sleep(300);
    expect(launches()).toHaveLength(1);
    expect(chat.read().dead).toContain("Not logged in");
  });

  test("a late exit is not retried, and ends the running and the waiting turn with two lines", async () => {
    script([[init(), text("partial"), { stderr: "line one\nline two" }, { crash: true }]]);
    const { chat, seen } = start();
    send(chat, "one", "t1");
    send(chat, "two", "t2");
    await until(ended(seen, 2));
    await Bun.sleep(300);
    expect(launches()).toHaveLength(1);
    const ends = seen.filter((e) => e.kind === "chat-turn-end");
    expect(ends.map((e) => [e.data.turn, e.data.exit])).toEqual([
      ["t1", "the agent exited before the reply ended"],
      ["t2", "the agent exited before this message got an answer"],
    ]);
    expect(ends[0]?.data.error).toBe("line one\nline two");
    expect(chat.read().open).toEqual([]);
    expect(seen.some((e) => e.kind === "chat-dead")).toBe(true);
  });

  test("each full task list replaces the background count, and the exit of the agent zeroes it", async () => {
    const list = (n: number) => ({
      event: {
        type: "system",
        subtype: "background_tasks_changed",
        tasks: Array.from({ length: n }, (_, i) => ({ task_id: `t${i}` })),
      },
    });
    script([
      [init(), list(2), list(2), text("hi"), done, list(1), { stderr: "died" }, { crash: true }],
    ]);
    const { chat, seen } = start();
    send(chat, "one", "t1");
    await until(() => seen.some((e) => e.kind === "chat-dead"));
    const counts = seen.filter((e) => e.kind === "chat-tasks").map((e) => e.data.count);
    expect(counts).toEqual([2, 1, 0]);
    expect(chat.read().tasks).toBe(0);
  });

  test("the dead mark stays until the next message starts a new agent", async () => {
    script([[init(), { stderr: "died" }, { crash: true }]]);
    const { chat, seen } = start();
    send(chat, "one", "t1");
    await until(ended(seen, 1));
    await until(() => chat.read().dead !== undefined);
    expect(chat.read().dead).toBe("died");
    send(chat, "again", "t2");
    // A chat launch replays the script from its first reply, so the new agent dies the same way.
    await until(() => launches().length === 2);
    await until(() => seen.filter((e) => e.kind === "chat-dead").length === 2);
    const kinds = seen.map((e) => e.kind);
    const alive = kinds.indexOf("chat-alive");
    expect(alive).toBeGreaterThan(kinds.indexOf("chat-dead"));
    expect(alive).toBeLessThan(kinds.lastIndexOf("chat-dead"));
  });

  test("closing the chat sets no dead mark", async () => {
    script([[init(), text("working")]]);
    const { chat, seen } = start();
    send(chat, "one", "t1");
    await until(() => seen.some((e) => e.kind === "chat-block"));
    chat.close();
    await Bun.sleep(300);
    expect(chat.read().dead).toBeUndefined();
    expect(seen.some((e) => e.kind === "chat-dead")).toBe(false);
  });
});

describe("interrupt", () => {
  test("asks the agent to stop the running turn, and is false when no turn runs", async () => {
    script([
      [init(), text("working")],
      [noSession, done],
    ]);
    const { chat, seen } = start();
    expect(chat.interrupt()).toBe(false);
    send(chat, "go", "t1");
    await until(() => seen.some((e) => e.kind === "chat-block"));
    expect(chat.interrupt()).toBe(true);
    await until(ended(seen, 1));
    expect(messages().at(-1).text).toContain('"subtype":"interrupt"');
  });
});

describe("the routes", () => {
  function serve() {
    const live: Live = startLive(join(project.dir, ".werk"));
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: makeHandler(
        { project: "p", pid: 1, live, read: () => foldLog(""), store: noStore },
        routes,
      ),
    });
    closers.push(() => {
      live.close();
      void server.stop(true);
    });
    return { base: `http://127.0.0.1:${server.port}`, live };
  }
  const post = (base: string, path: string, body: unknown, token?: string) =>
    fetch(`${base}${path}`, {
      method: "POST",
      body: JSON.stringify(body),
      headers: token ? { [TOKEN_HEADER]: token } : {},
    });

  test("the command read answers the names of the agent's start with no token", async () => {
    script([
      [
        {
          event: {
            type: "system",
            subtype: "init",
            session_id: "sess-1",
            slash_commands: ["review", "init"],
          },
        },
        done,
      ],
    ]);
    const { base, live } = serve();
    expect(await (await fetch(`${base}/api/chat/commands`)).json()).toEqual({ commands: [] });
    await post(base, "/api/chat/send", { text: "hi", turn: "t1" }, live.token);
    await until(() => logLines().length >= 2);
    const read = async () =>
      ((await (await fetch(`${base}/api/chat/commands`)).json()) as { commands: string[] })
        .commands;
    const end = Date.now() + 8000;
    while ((await read()).length === 0 && Date.now() < end) await Bun.sleep(20);
    expect(await read()).toEqual(["review", "init"]);
  });

  test("a send without the token is refused and no agent starts", async () => {
    script([[init(), done]]);
    const { base } = serve();
    const res = await post(base, "/api/chat/send", { text: "hi", turn: "t1" });
    expect(res.status).toBe(403);
    await Bun.sleep(200);
    expect(existsSync(`${scriptPath}.launches.jsonl`)).toBe(false);
    expect((await post(base, "/api/chat/interrupt", {})).status).toBe(403);
  });

  test("a send with the token starts a turn, and the read route returns the messages and settings", async () => {
    script([[init(), text("hello"), done]]);
    const { base, live } = serve();
    const res = await post(
      base,
      "/api/chat/send",
      { text: "hi", turn: "t1", card: "what" },
      live.token,
    );
    expect(res.status).toBe(200);
    await until(() => launches().length === 1 && logLines().length >= 3);
    const read = (await (await fetch(`${base}/api/chat`)).json()) as {
      messages: { text: string }[];
      settings: { model: string };
    };
    expect(read.messages.map((m) => m.text)).toEqual(["hi", "hello"]);
    expect(read.settings.model).toBe("claude-sonnet-5-5[1m]");
  });

  test("a bad body or a bad turn name is answered with an error", async () => {
    script([[init(), done]]);
    const { base, live } = serve();
    const refused = await post(
      base,
      "/api/chat/send",
      { text: "hi", turn: "bad name" },
      live.token,
    );
    expect(refused.status).toBe(400);
    expect(((await refused.json()) as { error: string }).error).toContain("turn name");
    const notJson = await fetch(`${base}/api/chat/send`, {
      method: "POST",
      body: "nope",
      headers: { [TOKEN_HEADER]: live.token },
    });
    expect(notJson.status).toBe(400);
    const get = await fetch(`${base}/api/chat/send`, { headers: { [TOKEN_HEADER]: live.token } });
    expect(get.status).toBe(405);
    const none = await post(base, "/api/chat/interrupt", {}, live.token);
    expect(await none.json()).toEqual({ interrupted: false });
  });
});

describe("the agent launch config", () => {
  const promptOf = (args: string[]) => args[args.indexOf("--append-system-prompt") + 1] as string;

  function rule(id: string, decide: boolean) {
    project.run([
      "add",
      id,
      "--title",
      `Rule ${id}`,
      "--why",
      "w",
      "--parent",
      "how",
      "--who",
      "me",
    ]);
    project.run(["accept", id, "--actor", "you"]);
    if (decide) {
      project.run(["kill", id, "--form", "revisit"]);
      project.run(["status", id, "decided"]);
    }
  }

  test("appends the instruction text and hands over the test-scope subagent", async () => {
    script([[init(), done]]);
    const { chat, seen } = start();
    send(chat, "go", "t1");
    await until(ended(seen, 1));
    const args = launches()[0].args as string[];
    expect(promptOf(args)).toContain("# Working with the decision map");
    const agents = JSON.parse(args[args.indexOf("--agents") + 1] as string);
    expect(Object.keys(agents)).toEqual(["test-scope"]);
  });

  test("lists a decided build rule and leaves an open one out", async () => {
    rule("rule-decided", true);
    rule("rule-open", false);
    script([[init(), done]]);
    const { chat, seen } = start();
    send(chat, "go", "t1");
    await until(ended(seen, 1));
    const prompt = promptOf(launches()[0].args as string[]);
    expect(prompt).toContain("#rule-decided — Rule rule-decided");
    expect(prompt).not.toContain("rule-open");
  });

  test("a scripted werk say writes a note through the launcher, with the role and no token", async () => {
    script([[init(), { run: { command: 'werk say what "hello from the agent"' } }, done]]);
    const { chat, seen } = start({ env: { ...process.env, WERK_TOKEN: "secret" } });
    send(chat, "go", "t1");
    await until(ended(seen, 1));
    const ran = records().find((r) => r.type === "run");
    expect(ran.code).toBe(0);
    expect(project.run(["inbox"]).out + project.run(["show", "what"]).out).toContain(
      "hello from the agent",
    );
    const env = launches()[0].env as Record<string, string>;
    expect(env.WERK_AGENT_ROLE).toBe("chat");
    expect(env.WERK_TOKEN).toBeUndefined();
    expect(env.PATH?.split(":")[0]).toContain("launcher");
  });

  test("appends no second copy when the project holds the shipped instruction file", async () => {
    const shipped = join(import.meta.dirname, "..", "agent", "instructions.md");
    const copy = join(project.dir, "server", "agent", "instructions.md");
    mkdirSync(dirname(copy), { recursive: true });
    writeFileSync(copy, readFileSync(shipped, "utf8"));
    script([[init(), done]]);
    const { chat, seen } = start();
    send(chat, "go", "t1");
    await until(ended(seen, 1));
    expect((launches()[0].args as string[]).join(" ")).not.toContain(
      "# Working with the decision map",
    );
  });
});

describe("the model, the effort and the context fill", () => {
  const OPUS_ID = "claude-opus-5-5";
  const usageText = (words: string) => ({
    event: {
      type: "assistant",
      session_id: "sess-1",
      message: {
        id: `m${++counter}`,
        content: [{ type: "text", text: words }],
        usage: {
          input_tokens: 50_000,
          output_tokens: 10_000,
          cache_read_input_tokens: 9_000,
          cache_creation_input_tokens: 1_000,
        },
      },
    },
  });
  const reported = {
    event: {
      type: "result",
      is_error: false,
      duration_ms: 10,
      total_cost_usd: 0,
      modelUsage: {
        "claude-sonnet-5-5[1m]": { contextWindow: 200_000 },
        [OPUS_ID]: { contextWindow: 1_000_000 },
      },
    },
  };
  const arg = (args: string[], flag: string) => args[args.indexOf(flag) + 1];

  test("a switch restarts the agent on the same session with the Opus id and effort medium", async () => {
    script([[init("sess-1"), done], [done]]);
    const { chat, seen } = start();
    send(chat, "one", "t1");
    await until(ended(seen, 1));
    expect(chat.configure({ model: OPUS_ID })).toEqual({ ok: true });
    await until(() => launches().length === 2);
    const args = launches()[1].args;
    expect(arg(args, "--model")).toBe(OPUS_ID);
    expect(arg(args, "--effort")).toBe("medium");
    expect(arg(args, "--resume")).toBe("sess-1");
    expect(args).not.toContain("--settings");
    expect(chat.read().settings).toMatchObject({ model: OPUS_ID, advisor: "", effort: "medium" });
    expect(seen.some((e) => e.kind === "chat-dead")).toBe(false);
  });

  test("an effort change restarts the agent at that effort", async () => {
    script([[init("sess-1"), done]]);
    const { chat, seen } = start();
    send(chat, "one", "t1");
    await until(ended(seen, 1));
    expect(chat.configure({ effort: "max" })).toEqual({ ok: true });
    await until(() => launches().length === 2);
    expect(arg(launches()[1].args, "--effort")).toBe("max");
    expect(arg(launches()[1].args, "--model")).toBe("claude-sonnet-5-5[1m]");
  });

  test("a switch and a clear are refused while a turn is open, and nothing changes", async () => {
    script([[init("sess-1"), text("working")]]);
    const { chat, seen } = start();
    send(chat, "go", "t1");
    await until(() => seen.some((e) => e.kind === "chat-block"));
    expect(chat.configure({ model: OPUS_ID })).toMatchObject({ ok: false });
    expect(chat.configure({ effort: "low" })).toMatchObject({ ok: false });
    expect(chat.clear()).toMatchObject({ ok: false });
    expect(chat.read().settings.model).toBe("claude-sonnet-5-5[1m]");
    expect(readSession(chatPaths(join(project.dir, ".werk"), "chat"))).toBe("sess-1");
    expect(launches()).toHaveLength(1);
  });

  test("any other pair or effort is refused", () => {
    const { chat } = start();
    expect(chat.configure({ model: "sonnet" })).toMatchObject({ ok: false });
    expect(chat.configure({ model: "claude-sonnet-5-5[1m]", advisor: "" })).toMatchObject({
      ok: false,
    });
    expect(chat.configure({ model: OPUS_ID, advisor: "claude-sonnet-5-5[1m]" })).toMatchObject({
      ok: false,
    });
    expect(chat.configure({ effort: "extreme" })).toMatchObject({ ok: false });
    expect(chat.read().settings.effort).toBe("high");
  });

  test("70,000 tokens of a call over the window of the turn result make a 35% fill that is saved", async () => {
    script([[init("sess-1"), usageText("hi"), reported]]);
    const { chat, seen } = start();
    expect(chat.read().settings).toMatchObject({ used: 0, window: 1_000_000 });
    send(chat, "one", "t1");
    await until(ended(seen, 1));
    expect(chat.read().settings).toMatchObject({ used: 70_000, window: 200_000 });
    expect(seen.filter((e) => e.kind === "chat-settings").length).toBeGreaterThan(0);
    chat.close();
    // A new server reads the saved fill before any message.
    expect(start().chat.read().settings).toMatchObject({ used: 70_000, window: 200_000 });
  });

  test("a switch keeps the fill and resets the window to the size of the new model", async () => {
    script([[init("sess-1"), usageText("hi"), reported]]);
    const { chat, seen } = start();
    send(chat, "one", "t1");
    await until(ended(seen, 1));
    chat.configure({ model: OPUS_ID });
    expect(chat.read().settings).toMatchObject({ used: 70_000, window: 200_000 });
    chat.configure({ model: "claude-sonnet-5-5[1m]" });
    expect(chat.read().settings).toMatchObject({ window: 1_000_000, effort: "high" });
  });

  test("the saved model and effort come back after a restart, and the next launch uses them", async () => {
    script([[init("sess-1"), done], [done]]);
    const first = start();
    first.chat.configure({ model: OPUS_ID, effort: "xhigh" });
    first.chat.close();
    const second = start();
    expect(second.chat.read().settings).toMatchObject({ model: OPUS_ID, effort: "xhigh" });
    send(second.chat, "one", "t1");
    await until(ended(second.seen, 1));
    expect(arg(launches()[0].args, "--model")).toBe(OPUS_ID);
    expect(arg(launches()[0].args, "--effort")).toBe("xhigh");
  });

  test("a clear forgets the session and the shown chat, keeps the log, the model and the effort", async () => {
    // Each launch of the fake plays its first reply to its first message.
    script([[init("sess-1"), usageText("a reply"), reported]]);
    const { chat, seen } = start();
    chat.configure({ effort: "low" });
    send(chat, "first question", "t1");
    await until(ended(seen, 1));
    const before = logLines().length;
    expect(chat.read().messages.length).toBeGreaterThan(0);
    expect(chat.clear()).toEqual({ ok: true });
    expect(seen.some((e) => e.kind === "chat-cleared")).toBe(true);
    const paths = chatPaths(join(project.dir, ".werk"), "chat");
    expect(readSession(paths)).toBeUndefined();
    expect(chat.read().messages).toEqual([]);
    expect(chat.read().settings).toMatchObject({ used: 0, effort: "low" });
    expect(logLines()).toHaveLength(before);

    send(chat, "second question", "t2");
    await until(ended(seen, 2));
    expect(launches().at(-1).args).not.toContain("--resume");
    expect(chat.read().messages.map((m) => m.text)).toEqual(["second question", "a reply"]);
    expect(logLines().map((l) => l.text)).toContain("first question");
  });

  test("the settings and clear routes need the token, and answer a refusal with an error", async () => {
    script([[init(), text("working")]]);
    const live: Live = startLive(join(project.dir, ".werk"));
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: makeHandler(
        { project: "p", pid: 1, live, read: () => foldLog(""), store: noStore },
        routes,
      ),
    });
    closers.push(() => {
      live.close();
      void server.stop(true);
    });
    const base = `http://127.0.0.1:${server.port}`;
    const post = (path: string, body: unknown, token?: string) =>
      fetch(`${base}${path}`, {
        method: "POST",
        body: JSON.stringify(body),
        headers: token ? { [TOKEN_HEADER]: token } : {},
      });
    expect((await post("/api/chat/settings", { effort: "low" })).status).toBe(403);
    expect((await post("/api/chat/clear", {})).status).toBe(403);
    expect((await post("/api/chat/settings", { effort: "low" }, live.token)).status).toBe(200);
    expect((await post("/api/chat/settings", { model: "x" }, live.token)).status).toBe(400);
    expect((await post("/api/chat/clear", {}, live.token)).status).toBe(200);
    await post("/api/chat/send", { text: "go", turn: "t1" }, live.token);
    await until(() => launches().length === 1);
    expect((await post("/api/chat/settings", { effort: "max" }, live.token)).status).toBe(400);
    expect((await post("/api/chat/clear", {}, live.token)).status).toBe(400);
  });
});

describe("questions from the agent", () => {
  const ask = (id: string, extra: Record<string, unknown> = {}) => ({
    ask: {
      id,
      tool: "Bash",
      input: { command: "curl example.com" },
      reason: "A network call",
      ...extra,
    },
  });
  const answers = () => records().filter((r) => r.type === "answer");
  const askLines = () => {
    const path = chatPaths(join(project.dir, ".werk"), "chat").asks;
    if (!existsSync(path)) return [];
    return readFileSync(path, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l));
  };
  const asked = (seen: Seen[]) => () => seen.some((e) => e.kind === "chat-ask");
  const closedAsks = (seen: Seen[]) => seen.filter((e) => e.kind === "chat-ask-closed");
  // The reply after the question ends the turn once the test sends an interrupt.
  const questionScript = (step: unknown) => script([[init(), step], [done]]);

  test("a question goes on the live channel and into the read, and an allow answers the agent once", async () => {
    questionScript(ask("q1"));
    const { chat, seen } = start();
    send(chat, "go", "t1");
    await until(asked(seen));
    const event = seen.find((e) => e.kind === "chat-ask") as Seen;
    expect(event.data.ask).toMatchObject({
      id: "q1",
      tool: "Bash",
      reason: "A network call",
      call: JSON.stringify({ command: "curl example.com" }, null, 2),
    });
    expect((event.data.ask as { rule?: string }).rule).toBeUndefined();
    expect(chat.read().asks.map((a) => a.id)).toEqual(["q1"]);

    expect(chat.answer({ id: "q1", decision: "allow" })).toEqual({ ok: true });
    await until(() => answers().length === 1);
    expect(answers()[0]).toMatchObject({ id: "q1", behavior: "allow" });
    expect(closedAsks(seen)).toHaveLength(1);
    expect(chat.read().asks).toEqual([]);
    expect(chat.answer({ id: "q1", decision: "deny" })).toEqual({
      ok: false,
      error: "the question is closed",
    });
    expect(chat.answer({ id: "never", decision: "allow" }).ok).toBe(false);
    expect(answers()).toHaveLength(1);
  });

  test("a deny answers the agent with a refusal, and the log line says deny", async () => {
    questionScript(ask("q1"));
    const { chat, seen } = start();
    send(chat, "go", "t1");
    await until(asked(seen));
    chat.answer({ id: "q1", decision: "deny" });
    await until(() => answers().length === 1);
    expect(answers()[0]).toMatchObject({ behavior: "deny" });
    await until(() => logLines().some((l) => l.kind === "tool result"));
    expect(askLines()).toHaveLength(1);
    expect(askLines()[0]).toMatchObject({
      tool: "Bash",
      reason: "A network call",
      decision: "deny",
      rules: [],
    });
  });

  test("a question form returns one line per question as the refusal reason, with no error shown", async () => {
    const input = {
      questions: [
        {
          question: "Which store?",
          header: "Store",
          multiSelect: false,
          options: [
            { label: "File", description: "One file" },
            { label: "Database", description: "A server" },
          ],
        },
        {
          question: "Which extras?",
          header: "Extras",
          multiSelect: true,
          options: [{ label: "Cache", description: "" }],
        },
      ],
    };
    questionScript(ask("q1", { tool: "AskUserQuestion", input }));
    const { chat, seen } = start();
    send(chat, "go", "t1");
    await until(asked(seen));
    const shown = chat.read().asks[0];
    expect(shown?.form?.questions.map((q) => [q.question, q.multi])).toEqual([
      ["Which store?", false],
      ["Which extras?", true],
    ]);
    expect(chat.answer({ id: "q1", decision: "answer", picks: [] }).ok).toBe(false);
    expect(
      chat.answer({
        id: "q1",
        decision: "answer",
        picks: [
          { labels: ["File"], other: "" },
          { labels: ["Cache"], other: "Redis" },
        ],
      }),
    ).toEqual({ ok: true });
    await until(() => answers().length === 1);
    expect(answers()[0].message).toBe(
      'For "Which store?": File\nFor "Which extras?": Cache, Redis',
    );
    expect(askLines().map((l) => l.decision)).toEqual(["answer"]);
    chat.interrupt();
    await until(ended(seen, 1));
    expect(
      seen.filter((e) => e.kind === "chat-turn-end").every((e) => e.data.error === undefined),
    ).toBe(true);
  });

  test("Always allow needs a suggestion, stores each rule once, and the next launch carries it", async () => {
    const suggestions = [
      {
        type: "addRules",
        rules: [{ toolName: "Bash", ruleContent: "curl:*" }],
        behavior: "allow",
        destination: "localSettings",
      },
      { type: "addDirectories", directories: ["/tmp/shared"], destination: "session" },
      { type: "setMode", mode: "acceptEdits", destination: "session" },
    ];
    script([[init(), ask("q1")], [ask("q2", { suggestions })], [done], [done]]);
    const { chat, seen } = start();
    send(chat, "go", "t1");
    await until(asked(seen));
    expect(chat.answer({ id: "q1", decision: "always" })).toEqual({
      ok: false,
      error: "the call came with no suggested rule",
    });
    chat.answer({ id: "q1", decision: "allow" });
    await until(() => answers().length === 1);
    chat.interrupt();
    await until(() => chat.read().asks.some((a) => a.id === "q2"));
    expect(chat.read().asks[0]?.rule).toBe("Bash(curl:*), /tmp/shared");
    chat.answer({ id: "q2", decision: "always" });
    await until(() => answers().length === 2);
    expect(answers()[1].updatedPermissions).toEqual([
      {
        type: "addRules",
        rules: [{ toolName: "Bash", ruleContent: "curl:*" }],
        behavior: "allow",
        destination: "session",
      },
      { type: "addDirectories", directories: ["/tmp/shared"], destination: "session" },
    ]);
    chat.interrupt();
    await until(ended(seen, 1));

    const paths = chatPaths(join(project.dir, ".werk"), "chat");
    const stored = () => JSON.parse(readFileSync(paths.allow, "utf8"));
    expect(stored()).toEqual({ chat: { rules: ["Bash(curl:*)"], dirs: ["/tmp/shared"] } });
    expect(askLines().map((l) => l.decision)).toEqual(["allow", "always"]);
    expect(askLines()[1].rules).toEqual(["Bash(curl:*)", "/tmp/shared"]);

    // The next agent starts with the rule and the folder.
    chat.configure({ effort: "low" });
    await until(() => launches().length === 2);
    const args = launches()[1].args as string[];
    expect(args[args.indexOf("--allowedTools") + 1]?.split(",")).toContain("Bash(curl:*)");
    expect(args[args.indexOf("--add-dir") + 1]).toBe("/tmp/shared");
  });

  test("the answer route needs the token and refuses a second answer with a conflict", async () => {
    questionScript(ask("q1"));
    const live: Live = startLive(join(project.dir, ".werk"));
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: makeHandler(
        { project: "p", pid: 1, live, read: () => foldLog(""), store: noStore },
        routes,
      ),
    });
    closers.push(() => {
      live.close();
      void server.stop(true);
    });
    const base = `http://127.0.0.1:${server.port}`;
    const post = (path: string, body: unknown, token?: string) =>
      fetch(`${base}${path}`, {
        method: "POST",
        body: JSON.stringify(body),
        headers: token ? { [TOKEN_HEADER]: token } : {},
      });
    await post("/api/chat/send", { text: "go", turn: "t1" }, live.token);
    await until(() => live.chat.read().asks.length === 1);
    const body = { id: "q1", decision: "deny" };
    expect((await post("/api/chat/answer", body)).status).toBe(403);
    expect(
      (await post("/api/chat/answer", { id: "q1", decision: "maybe" }, live.token)).status,
    ).toBe(400);
    expect((await post("/api/chat/answer", body, live.token)).status).toBe(200);
    expect((await post("/api/chat/answer", body, live.token)).status).toBe(409);
    expect(answers()).toHaveLength(1);
  });

  test("an agent that exits closes its open questions", async () => {
    script([[init(), ask("q1"), { crash: true }]]);
    const { chat, seen } = start();
    send(chat, "go", "t1");
    await until(() => seen.some((e) => e.kind === "chat-dead"));
    expect(closedAsks(seen).length).toBeGreaterThan(0);
    expect(chat.read().asks).toEqual([]);
  });
});
