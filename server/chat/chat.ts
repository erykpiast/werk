// The chat conversation: one long-lived agent, the turns sent to it, and the live events of its
// replies. See #chat, #chat-agent-process, #chat-turns, #chat-stream, #chat-open-card, #chat-log
// and #chat-resume.
import { dirname } from "node:path";
import { buildLaunchConfig } from "../agent/launch-config";
import type { MapState } from "../map/fold";
import { type MapStore, openStore } from "../map/store";
import { type Agent, type Exit, startAgent } from "./agent";
import { addGrant, readGrant } from "./allow-store";
import {
  type Ask,
  answerText,
  controlResponse,
  type Decision,
  type PublicAsk,
  picksOf,
  publicAsk,
} from "./ask";
import { type AskDecision, appendAsk } from "./ask-log";
import { type Attachments, makeAttachments } from "./attachments";
import { makeChatLog, type Shown } from "./chat-log";
import {
  CHAT_NAME,
  chatPaths,
  clearSession,
  readSession,
  readSettings,
  readStored,
  writeSession,
  writeStored,
} from "./chat-store";
import { EXIT_STARTED, EXIT_UNSTARTED, exitError, retryCannotFix } from "./exit";
import { imageLines } from "./image-lines";
import { chatArgs } from "./launch-args";
import { type ChatSettings, defaultWindow, isEffort, pairOf, startEffort } from "./model";
import { buildOpenCard, type CardView, cardView, HOME_CARD } from "./open-card";
import { isNoSuchSession, makeStreamReader, type Part, type State } from "./stream";
import { makeTurnAssigner, validTurnName } from "./turns";

export type SendInput = {
  text: unknown;
  card?: unknown;
  turn: unknown;
  images?: unknown;
  /** Whether a button of the pane sent the message. */
  button?: unknown;
};
export type SendResult = { ok: true } | { ok: false; error: string };

/** What a page says about a question: the id, and the decision with its picks for a form. */
export type AnswerInput = { id: unknown; decision: unknown; picks?: unknown };

/** What a person may change: the model with its advisor, and the effort. */
export type ConfigureInput = { model?: unknown; advisor?: unknown; effort?: unknown };

export type Chat = {
  /** The pasted images of the conversation. */
  attachments: Attachments;
  /** Keeps a message as a turn and sends it to the agent when the turns before it ended. */
  send: (input: SendInput) => SendResult;
  /** Asks the running turn to stop. False when no turn runs. */
  interrupt: () => boolean;
  /**
   * Changes the model, the advisor or the effort. The agent stops on purpose and starts again on the
   * same session. Refused while any turn is open. See #chat-model and #chat-effort.
   */
  configure: (input: ConfigureInput) => SendResult;
  /** Forgets the stored session and the shown chat, and keeps the chat log. See #chat-context-pie. */
  clear: () => SendResult;
  /**
   * Answers one open question of the agent. A question that is closed, or was never asked, is
   * refused, so a question is answered once. See #chat-approval.
   */
  answer: (input: AnswerInput) => SendResult;
  /** The shown messages, the settings, the open turns, the open questions and the whole error of a dead agent. */
  read: () => {
    messages: Shown[];
    settings: ChatSettings;
    open: string[];
    asks: PublicAsk[];
    dead: string | undefined;
    /** How many background tasks the agent runs. */
    tasks: number;
  };
  /** The command names that the latest agent start named, without the leading slash. */
  commands: () => string[];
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

type Pending = { turn: string; text: string; card: string | undefined; button: boolean };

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
  /** The questions that the agent waits on. */
  asks: Map<string, Ask>;
  lastError: string | undefined;
  /** How many background tasks the agent's last task list held. See #chat-background-agents. */
  tasks: number;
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
  /** The command names of the latest start event. See #chat-command-source. */
  let commands: string[] = [];

  if (options.fresh) clearSession(paths);

  const emit = (kind: string, payload: Record<string, unknown>) =>
    options.send(`chat-${kind}`, JSON.stringify({ conversation: CHAT_NAME, ...payload }));

  const emitSettings = () => emit("settings", { settings: readSettings(paths) });

  /** Saves a new context fill and tells the pages. */
  const setFill = (change: { used?: number; window?: number }) => {
    const { settings, from } = readStored(paths);
    const next = { ...settings, ...change };
    if (next.used === settings.used && next.window === settings.window) return;
    writeStored(paths, { settings: next, from });
    emitSettings();
  };

  /** The window of the conversation's own model, not the advisor's, from the result of a turn. */
  const reportWindow = (windows: Record<string, number>) => {
    const { model } = readSettings(paths);
    const base = (id: string) => id.replace(/\[1m\]$/, "");
    const key =
      Object.keys(windows).find((id) => id === model) ??
      Object.keys(windows).find((id) => base(id) === base(model));
    const window = key === undefined ? undefined : windows[key];
    if (window !== undefined) setFill({ window });
  };

  /** Closes the questions of an agent that no longer waits on them, and tells the pages. */
  const dropAsks = (r: Run) => {
    for (const id of [...r.asks.keys()]) {
      r.asks.delete(id);
      emit("ask-closed", { id });
    }
  };

  /** The agent's tasks end with it, so the count goes to zero. */
  const dropTasks = (r: Run) => {
    if (r.tasks === 0) return;
    r.tasks = 0;
    emit("tasks", { count: 0 });
  };

  /** Stops the agent on purpose. True when one ran. */
  const stopRun = (): boolean => {
    if (!run) return false;
    dropAsks(run);
    dropTasks(run);
    run.stopped = true;
    run.agent.stop();
    run = undefined;
    log.endAgent();
    return true;
  };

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
      ...chatArgs({
        session,
        settings: readSettings(paths),
        allow: options.allow,
        grant: readGrant(paths, CHAT_NAME),
      }),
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
      asks: new Map(),
      lastError: undefined,
      tasks: 0,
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
      log.add({ speaker: "person", kind: "spoken", text: next.text, button: next.button });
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
    dropAsks(failed);
    dropTasks(failed);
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
    // A turn that ended waits on nothing.
    if (run) dropAsks(run);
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
    if (part.kind === "commands") {
      commands = part.names;
      return;
    }
    if (part.kind === "tasks") {
      if (r.tasks !== part.count) {
        r.tasks = part.count;
        emit("tasks", { count: part.count });
      }
      return;
    }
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
    if (part.kind === "ask") {
      r.asks.set(part.ask.id, part.ask);
      emit("ask", { ask: publicAsk(part.ask) });
      return;
    }
    if (part.kind === "ask-cancel") {
      if (r.asks.delete(part.id)) emit("ask-closed", { id: part.id });
      return;
    }
    if (part.kind === "usage") {
      setFill({ used: part.used });
      return;
    }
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
      reportWindow(part.windows);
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
    dropAsks(r);
    dropTasks(r);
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
      queue.push({
        turn,
        text: text + named.lines,
        card: card === "" ? undefined : card,
        button: input.button === true,
      });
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
    answer(input) {
      const ask = typeof input.id === "string" ? run?.asks.get(input.id) : undefined;
      if (!run || !ask) return { ok: false, error: "the question is closed" };
      const { decision } = input;
      let sent: Decision;
      let logged: AskDecision;
      if (decision === "allow") {
        sent = { behavior: "allow", input: ask.input };
        logged = "allow";
      } else if (decision === "always") {
        const { rules, dirs } = ask.grant;
        if (rules.length === 0 && dirs.length === 0) {
          return { ok: false, error: "the call came with no suggested rule" };
        }
        sent = { behavior: "allow", input: ask.input, grant: ask.grant };
        logged = "always";
      } else if (decision === "deny") {
        sent = { behavior: "deny", message: "The person denied this call." };
        logged = "deny";
      } else if (decision === "answer") {
        const picks = ask.form ? picksOf(input.picks, ask.form) : undefined;
        const message = ask.form && picks ? answerText(ask.form, picks) : "";
        if (message === "") return { ok: false, error: "the answer picks nothing" };
        sent = { behavior: "deny", message };
        logged = "answer";
      } else {
        return { ok: false, error: "the decision is not allow, always, deny or answer" };
      }
      run.asks.delete(ask.id);
      run.agent.write(controlResponse(ask.id, sent));
      const added =
        sent.behavior === "allow" && sent.grant ? [...sent.grant.rules, ...sent.grant.dirs] : [];
      if (sent.behavior === "allow" && sent.grant) addGrant(paths, CHAT_NAME, sent.grant);
      appendAsk(paths, {
        at: new Date(now()).toISOString(),
        tool: ask.tool,
        call: JSON.stringify(ask.input),
        reason: ask.reason,
        decision: logged,
        rules: added,
      });
      emit("ask-closed", { id: ask.id });
      return { ok: true };
    },
    configure(input) {
      if (closed) return { ok: false, error: "the chat is closed" };
      if (assigner.open().length > 0) {
        return { ok: false, error: "a turn is open: wait for the reply to end" };
      }
      const { settings: old, from } = readStored(paths);
      const pair = pairOf(input.model ?? old.model, input.advisor);
      if (!pair)
        return { ok: false, error: "the model and the advisor are not one of the two choices" };
      if (input.effort !== undefined && !isEffort(input.effort)) {
        return { ok: false, error: "the effort is not one of low, medium, high, xhigh and max" };
      }
      const switched = pair.model !== old.model;
      const effort = input.effort ?? (switched ? startEffort(pair.model) : old.effort);
      if (!switched && pair.advisor === old.advisor && effort === old.effort) return { ok: true };
      const next: ChatSettings = {
        ...pair,
        effort,
        used: old.used,
        window: switched ? defaultWindow(pair.model) : old.window,
      };
      writeStored(paths, { settings: next, from });
      const wasRunning = stopRun();
      emitSettings();
      if (wasRunning) {
        void readMap()
          .catch(() => undefined)
          .then((map) => {
            if (!closed) run ??= launch(map, false);
          });
      }
      return { ok: true };
    },
    clear() {
      if (closed) return { ok: false, error: "the chat is closed" };
      if (assigner.open().length > 0) {
        return { ok: false, error: "a turn is open: wait for the reply to end" };
      }
      clearSession(paths);
      stopRun();
      const { settings } = readStored(paths);
      writeStored(paths, { settings: { ...settings, used: 0 }, from: log.count() });
      emit("cleared", {});
      emitSettings();
      return { ok: true };
    },
    read: () => ({
      messages: log.shown().filter((line) => line.n >= readStored(paths).from),
      settings: readSettings(paths),
      open: assigner.open(),
      asks: [...(run?.asks.values() ?? [])].map(publicAsk),
      dead,
      tasks: run?.tasks ?? 0,
    }),
    commands: () => commands,
    close() {
      closed = true;
      stopRun();
      log.endAgent();
    },
  };
}
