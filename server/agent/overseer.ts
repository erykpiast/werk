// The overseer: plain code that reads one pipeline session's event stream. It answers a builder's
// permission asks through a classification call and cancels a silent session. Every act it takes is a
// line in the session log. See #build-overseer, #build-overseer-asks and #build-overseer-silence.
import type { Agent } from "../chat/agent";
import { type Ask, cancelledAsk, controlResponse, parseAsk } from "../chat/ask";
import { classifierPrompt, lineFacts, parseVerdict } from "./overseer-policy";

/** Asks the classification call and returns its answer text, or undefined when it gave none. */
export type Classify = (prompt: string, signal: AbortSignal) => Promise<string | undefined>;

export type Cancelled = "silence";

export type OverseerOptions = {
  agent: Agent;
  /** Appends one line to the session log. */
  record: (line: string) => void;
  /** Whether this session's permission asks are answered here. */
  answersAsks: boolean;
  classify: Classify;
  ticket: string;
  silenceMs: number;
  askTimeoutMs: number;
  now?: () => number;
};

export type Overseer = {
  /** Reads one stream line. */
  onLine: (line: string) => void;
  /** Stops the timer; the session ended. */
  stop: () => void;
  /** The reason the overseer cancelled the session, or undefined. */
  cancelled: () => Cancelled | undefined;
};

const act = (fields: Record<string, unknown>) =>
  JSON.stringify({ type: "werk_overseer", ...fields });

export function startOverseer(options: OverseerOptions): Overseer {
  const { agent, record, silenceMs } = options;
  const now = options.now ?? Date.now;
  const running = new Set<string>();
  const waiting = new Set<string>();
  const withdrawn = new Set<string>();
  let lastEvent: number | undefined;
  let reason: Cancelled | undefined;
  let ended = false;

  // The clock starts at the first event, so start-up time under load is not silence.
  const timer = setInterval(
    () => {
      if (lastEvent === undefined || reason !== undefined) return;
      // A running tool call or an ask that waits for its answer is not silence.
      if (running.size > 0 || waiting.size > 0) return;
      if (now() - lastEvent <= silenceMs) return;
      reason = "silence";
      record(act({ act: "cancel", reason, silentMs: now() - lastEvent }));
      agent.stop();
    },
    Math.min(1000, Math.max(10, Math.floor(silenceMs / 5))),
  );

  async function answer(ask: Ask): Promise<void> {
    record(act({ act: "ask", id: ask.id, tool: ask.tool, input: ask.input }));
    waiting.add(ask.id);
    const abort = new AbortController();
    const timeout = setTimeout(() => abort.abort(), options.askTimeoutMs);
    let text: string | undefined;
    let failed = false;
    try {
      text = await options.classify(classifierPrompt(ask, options.ticket), abort.signal);
    } catch {
      failed = true;
    } finally {
      clearTimeout(timeout);
    }
    const verdict = parseVerdict(failed || abort.signal.aborted ? undefined : text);
    waiting.delete(ask.id);
    lastEvent = now();
    if (ended || withdrawn.has(ask.id) || reason !== undefined) return;
    record(
      act({
        act: verdict.verdict,
        id: ask.id,
        comment: verdict.comment,
        ...(abort.signal.aborted ? { timedOut: true } : {}),
      }),
    );
    agent.write(
      controlResponse(
        ask.id,
        verdict.verdict === "allow"
          ? { behavior: "allow", input: ask.input }
          : { behavior: "deny", message: verdict.comment || "The overseer denied this call." },
      ),
    );
  }

  return {
    onLine(line) {
      lastEvent = now();
      const facts = lineFacts(line);
      for (const id of facts.opened) running.add(id);
      for (const id of facts.closed) running.delete(id);
      if (facts.partial) return;
      let event: Record<string, unknown>;
      try {
        event = JSON.parse(line) as Record<string, unknown>;
      } catch {
        return;
      }
      const gone = cancelledAsk(event);
      if (gone !== undefined) withdrawn.add(gone);
      if (!options.answersAsks) return;
      const ask = parseAsk(event);
      if (ask) void answer(ask);
    },
    stop() {
      ended = true;
      clearInterval(timer);
    },
    cancelled: () => reason,
  };
}
