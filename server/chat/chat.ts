// The chat conversation: one long-lived agent, the turns sent to it, and the live events of its
// replies. See #chat, #chat-agent-process, #chat-turns, #chat-stream, #chat-open-card, #chat-log
// and #chat-resume.
import { dirname } from "node:path";
import { buildLaunchConfig } from "../agent/launch-config";
import type { MapState } from "../map/fold";
import { type MapStore, openStore } from "../map/store";
import { type Agent, type Exit, startAgent } from "./agent";
import { type Attachments, makeAttachments } from "./attachments";
import { makeChatLog, type Shown } from "./chat-log";
import {
  CHAT_NAME,
  chatPaths,
  clearSession,
  readSession,
  readSettings,
  writeSession,
} from "./chat-store";
import { EXIT_STARTED, EXIT_UNSTARTED, exitError, retryCannotFix } from "./exit";
import { imageLines } from "./image-lines";
import { chatArgs, type Settings } from "./launch-args";
import { buildOpenCard, type CardView, cardView, HOME_CARD } from "./open-card";
import { isNoSuchSession, makeStreamReader, type Part, type State } from "./stream";
import { makeTurnAssigner, validTurnName } from "./turns";

export type SendInput = { text: unknown; card?: unknown; turn: unknown; images?: unknown };
export type SendResult = { ok: true } | { ok: false; error: string };

export type Chat = {
  /** The pasted images of the conversation. */
  attachments: Attachments;
  /** Keeps a message as a turn and sends it to the agent when the turns before it ended. */
  send: (input: SendInput) => SendResult;
  /** Asks the running turn to stop. False when no turn runs. */
  interrupt: () => boolean;
  /** The shown messages, the settings, the open turns and the whole error of a dead agent. */
  read: () => { messages: Shown[]; settings: Settings; open: string[]; dead: string | undefined };
  /** Stops the agent on purpose. */
  close: () => void;
};

export type ChatOptions = {
  mapDir: string;
  /** Sends one event of the named kind on the live channel. */
  send: (kind: string, data?: string) => void;
  /** The serve allow flag: it narrows the default allowlist. */
  allow?: string;
  /** The serve new flag: the stored session is dropped and the conversation starts fresh. */
  fresh?: boolean;
  /** The environment the agent starts from. */
  env?: Record<string, string | undefined>;
  now?: () => number;
};

type Pending = { turn: string; text: string; card: string | undefined };

type Run = {
  agent: Agent;
  read: (line: string) => Part[];
  /** The agent named its session. */
  named: boolean;
  /** The agent wrote something of the turn: its session id or a part of a reply. */
  wrote: boolean;
  /** This launch is the one retry of an early exit, or a replay into a new session. */
  retried: boolean;
  /** The launch carried a stored session to resume. */
  resumed: boolean;
  /** What this agent last heard of the open card. */
  heard: string | undefined;
  /** werk stopped it on purpose. */
  stopped: boolean;
  lastError: string | undefined;
};

type Current = {
  turn: string;
  startedAt: number;
  state: State;
  /** Output tokens of the messages that finished, and of the one that streams. */
  base: number;
  streaming: number;
  statusAt: number;
};

const STATUS_MS = 1000;
const MAX_TEXT = 200_000;
const MAX_CARD_ID = 200;
const MAX_IMAGES = 20;

export function makeChat(options: ChatOptions): Chat {
  const now = options.now ?? Date.now;
  const paths = chatPaths(options.mapDir, CHAT_NAME);
  const projectDir = dirname(options.mapDir);
  const log = makeChatLog(paths);
  const attachments = makeAttachments(options.mapDir);
  const assigner = makeTurnAssigner();
  const queue: Pending[] = [];
  let store: Promise<MapStore> | undefined;
  let run: Run | undefined;
  let current: Current | undefined;
  let inflight: Pending | undefined;
  let closed = false;
  let interrupts = 0;
  /** The whole error of the agent that exited on its own, until the next agent starts. */
  let dead: string | undefined;

  if (options.fresh) clearSession(paths);

  const emit = (kind: string, payload: Record<string, unknown>) =>
    options.send(`chat-${kind}`, JSON.stringify({ conversation: CHAT_NAME, ...payload }));

  const readMap = async () => {
    store ??= openStore(options.mapDir);
    return (await store).read().map;
  };

  const emitStatus = (c: Current) => {
    c.statusAt = now();
    emit("status", {
      turn: c.turn,
      state: c.state,
      seconds: Math.round((now() - c.startedAt) / 1000),
      tokens: c.base + c.streaming,
    });
  };

  const begin = (turn: string): Current => {
    emit("turn-start", { turn });
    return { turn, startedAt: now(), state: "thinking", base: 0, streaming: 0, statusAt: 0 };
  };

  const launch = (map: MapState | undefined, retried: boolean): Run => {
    if (dead !== undefined) {
      dead = undefined;
      emit("alive", {});
    }
    const session = readSession(paths);
    const config = buildLaunchConfig({
      role: "chat",
      projectDir,
      baseEnv: options.env,
      map: map && {
        cards: [...map.nodes.values()]
          .filter((node) => node.kind === "card")
          .map(({ id, title, status, parent, ghost }) => ({ id, title, status, parent, ghost })),
      },
    });
    const args = [
      ...chatArgs({ session, settings: readSettings(paths), allow: options.allow }),
      ...config.args,
    ];
    const env = config.env;
    log.beginAgent();
    const agent = startAgent({
      args,
      env,
      cwd: projectDir,
      onLine: (line) => onLine(started, line),
    });
    const started: Run = {
      agent,
      read: makeStreamReader(),
      named: false,
      wrote: false,
      retried,
      resumed: session !== undefined,
      heard: undefined,
      stopped: false,
      lastError: undefined,
    };
    void agent.exited.then((exit) => onExit(started, exit));
    return started;
  };

  /** Tells the agent a message with its open-card line. */
  const deliver = async (next: Pending, record: boolean, retried = false) => {
    const id = next.card ?? HOME_CARD;
    let card: CardView | undefined;
    let map: MapState | undefined;
    try {
      map = await readMap();
      card = cardView(map, id);
    } catch {}
    if (closed) return;
    run ??= launch(map, retried);
    const open = buildOpenCard({ id, card, heard: run.heard });
    run.heard = open.heard;
    if (record) {
      log.add({ speaker: "person", kind: "tooling", text: open.text });
      log.add({ speaker: "person", kind: "spoken", text: next.text });
    }
    inflight = next;
    run.agent.write({
      type: "user",
      message: { role: "user", content: `${open.text}\n\n${next.text}` },
    });
  };

  const pump = () => {
    if (current !== undefined || closed) return;
    const next = queue.shift();
    if (!next) return;
    current = begin(next.turn);
    void deliver(next, true);
  };

  /** The stored session does not exist: drop it and send the waiting message on a new session. */
  const recover = (failed: Run) => {
    failed.stopped = true;
    failed.agent.stop();
    run = undefined;
    clearSession(paths);
    log.endAgent({ keep: true });
    if (inflight) void deliver(inflight, false, true);
  };

  const finishTurn = (end: { durationMs: number; costUsd: number; error?: string }) => {
    const turn = assigner.end();
    if (turn === undefined) return;
    const duration = end.durationMs > 0 ? end.durationMs : now() - (current?.startedAt ?? now());
    emit("turn-end", {
      turn,
      durationMs: duration,
      costUsd: end.costUsd,
      ...(end.error === undefined ? {} : { error: end.error }),
    });
    current = undefined;
    inflight = undefined;
    pump();
  };

  const onPart = (r: Run, part: Part) => {
    if (part.kind === "session") {
      if (readSession(paths) !== part.id) writeSession(paths, part.id);
      r.named = true;
      r.wrote = true;
      log.name(part.id);
      return;
    }
    if (part.kind === "end" && part.error !== undefined && !r.named) {
      // An error result before the session is named is not a finished turn.
      if (r.resumed && isNoSuchSession(part.error)) recover(r);
      else r.lastError = part.error;
      return;
    }

    r.wrote = true;
    const { turn, opened } = assigner.part();
    if (opened || current === undefined) current = begin(turn);
    const c = current;

    if (part.kind === "state") {
      c.state = part.state;
      emitStatus(c);
    } else if (part.kind === "tokens") {
      if (part.start) c.base += c.streaming;
      c.streaming = part.output;
      emitStatus(c);
    } else if (part.kind === "token") {
      emit("token", { turn, id: part.id, text: part.text });
      if (now() - c.statusAt >= STATUS_MS) emitStatus(c);
    } else if (part.kind === "block") {
      emit("block", {
        turn,
        id: part.id,
        block: part.block,
        text: part.text,
        ...(part.tool === undefined ? {} : { tool: part.tool }),
      });
      if (part.block !== "thinking") {
        log.add({
          speaker: "agent",
          kind: part.block === "text" ? "spoken" : part.block,
          text: part.text,
        });
      }
    } else {
      finishTurn(part);
    }
  };

  const onLine = (r: Run, line: string) => {
    if (r !== run) return;
    for (const part of r.read(line)) {
      if (r !== run) return;
      onPart(r, part);
    }
  };

  const onExit = (r: Run, exit: Exit) => {
    if (r !== run) return;
    run = undefined;
    if (r.stopped) return;
    if (!r.named && r.resumed && isNoSuchSession(exit.stderr)) {
      recover(r);
      return;
    }
    const error = exitError({ ...exit, lastError: r.lastError });
    if (!r.wrote && !r.retried && inflight && !retryCannotFix(error)) {
      // The agent wrote nothing of the turn, so one more run on the same session repeats nothing.
      log.endAgent({ keep: true });
      void deliver(inflight, false, true);
      return;
    }
    log.endAgent();
    const started = current !== undefined;
    const startedAt = current?.startedAt ?? now();
    const turns = assigner.endAll();
    queue.length = 0;
    inflight = undefined;
    current = undefined;
    dead = error;
    for (const [index, turn] of turns.entries()) {
      const ran = started && index === 0;
      emit("turn-end", {
        turn,
        durationMs: ran ? now() - startedAt : 0,
        costUsd: 0,
        error,
        exit: ran ? EXIT_STARTED : EXIT_UNSTARTED,
      });
    }
    emit("dead", { error });
  };

  return {
    attachments,
    send(input) {
      if (closed) return { ok: false, error: "the chat is closed" };
      const { text, card, turn } = input;
      if (typeof text !== "string" || text.trim() === "" || text.length > MAX_TEXT) {
        return { ok: false, error: "the message is empty or too long" };
      }
      if (card !== undefined && (typeof card !== "string" || card.length > MAX_CARD_ID)) {
        return { ok: false, error: "the open card is not a card id" };
      }
      if (!validTurnName(turn)) {
        return {
          ok: false,
          error: "the turn name must be short and plain: letters, digits, - and _",
        };
      }
      const named = imageLines(input.images, attachments, MAX_IMAGES);
      if (!named.ok) return { ok: false, error: named.error };
      if (!assigner.send(turn)) return { ok: false, error: `a turn named ${turn} is still open` };
      queue.push({ turn, text: text + named.lines, card: card === "" ? undefined : card });
      pump();
      return { ok: true };
    },
    interrupt() {
      if (current === undefined || run === undefined) return false;
      interrupts += 1;
      run.agent.write({
        type: "control_request",
        request_id: `interrupt-${interrupts}`,
        request: { subtype: "interrupt" },
      });
      return true;
    },
    read: () => ({
      messages: log.shown(),
      settings: readSettings(paths),
      open: assigner.open(),
      dead,
    }),
    close() {
      closed = true;
      if (run) {
        run.stopped = true;
        run.agent.stop();
        run = undefined;
      }
      log.endAgent();
    },
  };
}
