// The overseer: plain code that reads one pipeline session's event stream. It answers a builder's
// permission asks through a classification call, cancels a silent session, cancels a frozen tool call,
// cancels a looping session and extends the wall-clock cap of a healthy one. Every act it takes is a
// line in the session log. See #build-overseer, #build-overseer-asks, #build-overseer-silence,
// #build-overseer-inflight and #build-overseer-loop.
import type { Agent } from "../chat/agent";
import { type Ask, cancelledAsk, controlResponse, parseAsk } from "../chat/ask";
import {
  classifierPrompt,
  descendants,
  lineFacts,
  loopPrompt,
  MAX_STRETCHES,
  type Proc,
  parseLoopVerdict,
  parseProcessTable,
  parseVerdict,
} from "./overseer-policy";

/** Asks the classification call and returns its answer text, or undefined when it gave none. */
export type Classify = (prompt: string, signal: AbortSignal) => Promise<string | undefined>;

export type Cancelled = "silence" | "frozen" | "loop" | "cap";

/** What one read of the process table gave: the processes below the agent, or a failed read. */
export type Probe = { ok: true; procs: Proc[] } | { ok: false };

/** Reads the process table and returns the processes below the agent's own process. */
export type ProbeFn = (agentPid: number) => Promise<Probe>;

/** The process table through `ps`. A read that cannot run is a failed probe. */
export const psProbe: ProbeFn = async (agentPid) => {
  try {
    const run = Bun.spawn(["ps", "-A", "-o", "pid=,ppid=,time="], {
      stdout: "pipe",
      stderr: "ignore",
    });
    const [text, code] = await Promise.all([new Response(run.stdout).text(), run.exited]);
    if (code !== 0) return { ok: false };
    return { ok: true, procs: descendants(parseProcessTable(text), agentPid) };
  } catch {
    return { ok: false };
  }
};

export type OverseerOptions = {
  agent: Agent;
  /** Appends one line to the session log. */
  record: (line: string) => void;
  /** Whether this session's permission asks are answered here. */
  answersAsks: boolean;
  /** Whether every ask is refused at once, with no classification and no wait. */
  deniesAsks?: boolean;
  classify: Classify;
  ticket: string;
  silenceMs: number;
  askTimeoutMs: number;
  /** How often the classifier judges whether the session loops. */
  loopMs: number;
  /** The wall-clock cap of the session. */
  capMs: number;
  probe: ProbeFn;
  /** Kills one process of a frozen call. */
  kill: (pid: number) => void;
  now?: () => number;
};

export type Overseer = {
  /** Reads one stream line. */
  onLine: (line: string) => void;
  /** Stops the timer; the session ended. */
  stop: () => void;
  /** The reason the overseer cancelled the session, or undefined. */
  cancelled: () => Cancelled | undefined;
  /** The classifier's reason when it judged the session looping, else undefined. */
  loopReason: () => string | undefined;
  /** How many samples of the process table were taken, and how many of them failed. */
  samples: () => { samples: number; failed: number };
};

const act = (fields: Record<string, unknown>) =>
  JSON.stringify({ type: "werk_overseer", ...fields });

export function startOverseer(options: OverseerOptions): Overseer {
  const { agent, record, silenceMs } = options;
  const now = options.now ?? Date.now;
  const running = new Set<string>();
  const waiting = new Set<string>();
  const withdrawn = new Set<string>();
  const began = now();
  let lastEvent: number | undefined;
  let reason: Cancelled | undefined;
  let loopWhy: string | undefined;
  let ended = false;

  // In-flight state: the flat time of the running calls, and the last CPU total that was read.
  let tickedAt = began;
  let flatMs = 0;
  let eventSeen = false;
  let lastCpu: number | undefined;
  let probing = false;
  let samples = 0;
  let failed = 0;

  // Loop state: the tool calls since the last verdict and the last verdict.
  let pending: { name: string; input: unknown }[] = [];
  let lastVerdict: "looping" | "not_looping" | undefined;
  let judging = false;
  let lastJudged = began;
  let stretch = 1;

  function cancel(why: Cancelled, fields: Record<string, unknown>): void {
    if (reason !== undefined) return;
    reason = why;
    record(act({ act: "cancel", reason: why, ...fields }));
    agent.stop();
  }

  /** Cancels the frozen call: its processes are killed and the agent gets the evidence as news. */
  function cancelCall(procs: Proc[]): void {
    const evidence = `The overseer cancelled your running tool call. Its process tree used no CPU time and wrote no output for ${Math.round(flatMs / 1000)} seconds, so it is frozen. Processes killed: ${procs.map((p) => p.pid).join(", ")}.`;
    record(act({ act: "cancel_call", flatMs, pids: procs.map((p) => p.pid), evidence }));
    for (const proc of procs) options.kill(proc.pid);
    agent.write({ type: "user", message: { role: "user", content: evidence } });
    flatMs = 0;
    lastCpu = undefined;
  }

  async function sample(elapsed: number): Promise<void> {
    if (agent.pid === undefined) return;
    probing = true;
    let probe: Probe;
    try {
      probe = await options.probe(agent.pid);
    } catch {
      probe = { ok: false };
    } finally {
      probing = false;
    }
    if (ended || reason !== undefined || running.size === 0) return;
    samples++;
    if (!probe.ok) {
      // A failed read is unknown: it adds nothing to the flat time and cancels nothing.
      failed++;
      record(act({ act: "probe_failed" }));
      return;
    }
    const cpu = probe.procs.reduce((total, proc) => total + proc.cpuMs, 0);
    const grew = eventSeen || (lastCpu !== undefined && cpu > lastCpu);
    eventSeen = false;
    lastCpu = cpu;
    flatMs = grew ? 0 : flatMs + elapsed;
    if (flatMs <= silenceMs) return;
    if (probe.procs.length === 0) {
      cancel("frozen", { flatMs, why: "a frozen call with no process of its own" });
      return;
    }
    cancelCall(probe.procs);
  }

  async function judge(): Promise<void> {
    judging = true;
    const calls = pending;
    const abort = new AbortController();
    const timeout = setTimeout(() => abort.abort(), options.askTimeoutMs);
    let text: string | undefined;
    try {
      text = await options.classify(loopPrompt(calls, options.ticket), abort.signal);
    } catch {
      text = undefined;
    } finally {
      clearTimeout(timeout);
      judging = false;
    }
    if (ended || reason !== undefined) return;
    const verdict = parseLoopVerdict(abort.signal.aborted ? undefined : text);
    lastVerdict = verdict === undefined ? undefined : verdict.looping ? "looping" : "not_looping";
    if (verdict === undefined) {
      record(act({ act: "loop_verdict", verdict: "none" }));
      return;
    }
    pending = pending.slice(calls.length);
    record(
      act({
        act: "loop_verdict",
        verdict: lastVerdict,
        reason: verdict.reason,
        calls: calls.length,
      }),
    );
    if (verdict.looping) {
      loopWhy = verdict.reason;
      cancel("loop", { why: verdict.reason });
    }
  }

  // The clock starts at the first event, so start-up time under load is not silence.
  const timer = setInterval(
    () => {
      if (reason !== undefined) return;
      const tick = now();
      const elapsed = tick - tickedAt;
      tickedAt = tick;
      if (!judging && pending.length > 0 && tick - lastJudged >= options.loopMs) {
        lastJudged = tick;
        void judge();
      }
      // The cap: a session not judged looping gets another stretch, up to four in all.
      // A verdict still on its way is awaited, so a slow classifier never reads as no verdict.
      if (tick - began >= stretch * options.capMs && !judging) {
        if (lastVerdict === "not_looping" && stretch < MAX_STRETCHES) {
          stretch++;
          record(act({ act: "extend", stretch }));
        } else {
          cancel("cap", {
            verdict: lastVerdict ?? "none",
            stretches: stretch,
            ...(lastVerdict === "looping" ? { why: loopWhy } : {}),
          });
          return;
        }
      }
      if (lastEvent === undefined) return;
      // An ask that waits for its answer is not silence.
      if (waiting.size > 0) return;
      if (running.size > 0) {
        // A running tool call is judged by its process tree and its stream, not by the silence clock.
        if (!probing) void sample(elapsed);
        return;
      }
      if (tick - lastEvent <= silenceMs) return;
      cancel("silence", { silentMs: tick - lastEvent });
    },
    Math.min(1000, Math.max(10, Math.floor(Math.min(silenceMs, options.loopMs) / 5))),
  );

  function refuse(ask: Ask): void {
    const comment = "A plan writer has no one to ask, so the call is refused.";
    record(act({ act: "ask", id: ask.id, tool: ask.tool, input: ask.input }));
    record(act({ act: "deny", id: ask.id, comment }));
    agent.write(controlResponse(ask.id, { behavior: "deny", message: comment }));
  }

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
      eventSeen = true;
      const facts = lineFacts(line);
      pending.push(...facts.calls);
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
      if (!options.answersAsks && !options.deniesAsks) return;
      const ask = parseAsk(event);
      if (!ask) return;
      if (options.deniesAsks) refuse(ask);
      else void answer(ask);
    },
    stop() {
      if (ended) return;
      ended = true;
      clearInterval(timer);
      if (samples > 0) record(act({ act: "samples", samples, failed }));
    },
    cancelled: () => reason,
    loopReason: () => loopWhy,
    samples: () => ({ samples, failed }),
  };
}
