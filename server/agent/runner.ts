// The one runner that starts every pipeline agent, whatever its role. See #pipe-agent-runner.
// It sets the role and the session tag, the project settings, the tools and the session log, and it
// writes the session's start and end to the board log (builder) and to the pipeline log (every role).
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { SESSION_LOG_DIR, sessionLogPath } from "../board/running";
import { openBoard } from "../board/store";
import { type Agent, type Exit, startAgent } from "../chat/agent";
import { LOG_FILE, MAP_FOLDER } from "../map/store";
import { openPipelineLog } from "../pipeline/log";
import type { FoldedMap } from "./build-rule-titles";
import { buildLaunchConfig } from "./launch-config";
import { type Cancelled, type Classify, type ProbeFn, psProbe, startOverseer } from "./overseer";
import { askTimeoutMs, capMs, lineFacts, loopIntervalMs, silenceLimitMs } from "./overseer-policy";
import {
  agentArgs,
  agentEnv,
  type Env,
  getsInstructions,
  isPlanWriter,
  type Role,
} from "./run-policy";
import { costOfLine, NO_COST } from "./session-cost";

export type RunRequest = {
  role: Role;
  /** The start folder of the agent. */
  cwd: string;
  /** The first message of the agent. */
  prompt: string;
  /** The id that every pipeline step of one plan or build shares. */
  run: string;
  /** The map folder that holds the board log, the pipeline log and the session logs. */
  mapDir: string;
  model?: string;
  /** The project's own settings. A builder takes these; the starting process's own are the default. */
  project?: Env;
  projectDir?: string;
  map?: FoldedMap;
  /** The environment the agent starts from. */
  baseEnv?: Env;
  /** Sees every stream line as it arrives. */
  onLine?: (line: string) => void;
  /** Gets the live agent right after it starts, for an overseer that must stop it. */
  onStart?: (agent: Agent, session: string) => void;
  /** Why a step started, for a role that has more than one cause: the arbiter's gap or dispute. */
  cause?: string;
  /** The builder pass the session belongs to, written in its started event. */
  pass?: number;
  /** The files a plan writer may write. Every other write is refused. */
  writes?: string[];
  /** A plan writer's silence cap in milliseconds, from the caller. Default: the policy's. */
  silenceMs?: number;
  /** A plan writer's wall-clock cap in milliseconds, from the caller. Default: the policy's. */
  capMs?: number;
  /** The ticket text that the classification call judges a builder's ask against. Default: the prompt. */
  ticket?: string;
  /** The classification call for an ask. Default: a session of the role classifier. */
  classify?: Classify;
  /** Reads the process table for the in-flight check. Default: `ps`. */
  probe?: ProbeFn;
  /** Kills one process of a frozen tool call. Default: SIGKILL. */
  kill?: (pid: number) => void;
  now?: () => Date;
};

export type RunResult = {
  session: string;
  exit: Exit;
  logPath: string;
  /** Why the overseer cancelled the session, or undefined when it did not. */
  cancelled?: Cancelled;
  /** The classifier's reason when it judged the session looping. */
  loopReason?: string;
};

/** The reply text of a finished classifier session. */
export function replyText(line: string): string | undefined {
  try {
    const event = JSON.parse(line) as { type?: string; result?: unknown };
    return event.type === "result" && typeof event.result === "string" ? event.result : undefined;
  } catch {
    return undefined;
  }
}

function classifierRunner(request: RunRequest): Classify {
  return async (prompt, signal) => {
    let reply: string | undefined;
    let live: Agent | undefined;
    const stop = () => live?.stop();
    signal.addEventListener("abort", stop);
    try {
      await runAgent({
        role: "classifier",
        cwd: request.cwd,
        prompt,
        run: request.run,
        mapDir: request.mapDir,
        baseEnv: request.baseEnv,
        now: request.now,
        onStart(agent) {
          live = agent;
          if (signal.aborted) agent.stop();
        },
        onLine(line) {
          reply = replyText(line) ?? reply;
        },
      });
    } finally {
      signal.removeEventListener("abort", stop);
    }
    return reply;
  };
}

function newSession(role: Role, now: Date): string {
  const random = Math.random().toString(36).slice(2, 8);
  return `${role}-${now.getTime().toString(36)}-${random}`;
}

/** An empty map of its own, so scratch runs of the tool cannot write into the real one. */
function makeScratchMap(): { root: string; map: string } {
  const root = mkdtempSync(join(tmpdir(), "werk-scratch-"));
  const map = join(root, MAP_FOLDER);
  mkdirSync(map);
  writeFileSync(join(map, LOG_FILE), "");
  return { root, map };
}

export async function runAgent(request: RunRequest): Promise<RunResult> {
  const { role } = request;
  const now = request.now ?? (() => new Date());
  const session = newSession(role, now());
  const stamp = () => now().toISOString();

  const scratch = role === "builder" ? makeScratchMap() : undefined;
  const base = agentEnv(role, request.baseEnv ?? process.env, {
    session,
    project: request.project,
    scratchMap: scratch?.map,
  });
  const config = buildLaunchConfig({
    role,
    projectDir: request.projectDir,
    map: request.map,
    instructions: getsInstructions(role),
    baseEnv: base,
  });

  const relativeLog = join(SESSION_LOG_DIR, `${session}.jsonl`);
  const logPath = sessionLogPath(request.mapDir, relativeLog);
  mkdirSync(dirname(logPath), { recursive: true });
  const record = (line: string) =>
    appendFileSync(logPath, `${JSON.stringify({ at: stamp(), line })}\n`);

  const pipeline = openPipelineLog(request.mapDir);
  const board = role === "builder" ? await openBoard(request.mapDir) : undefined;
  const startedAt = now().getTime();
  pipeline.write([
    {
      type: "step_started",
      run: request.run,
      stepId: session,
      step: role,
      ...(request.cause === undefined ? {} : { cause: request.cause }),
      ...(request.pass === undefined ? {} : { pass: request.pass }),
      at: stamp(),
    },
  ]);

  let cost = NO_COST;
  let started = false;
  let stoppedAfterResult = false;
  let overseer: ReturnType<typeof startOverseer> | undefined;
  try {
    const agent: Agent = startAgent({
      args: agentArgs(role, config.args, request.model, request.writes),
      env: config.env,
      cwd: request.cwd,
      onLine(line) {
        // A piece of model text only keeps the silence clock armed; it is not a log line.
        if (!lineFacts(line).partial) record(line);
        overseer?.onLine(line);
        request.onLine?.(line);
        const spent = costOfLine(line);
        if (spent) cost = spent;
        let type: string | undefined;
        try {
          type = (JSON.parse(line) as { type?: string }).type;
        } catch {}
        if (type === "result") {
          stoppedAfterResult = true;
          agent.stop();
        }
      },
    });
    if (board && agent.pid !== undefined) {
      board.write([
        { type: "session_started", session, pid: agent.pid, log: relativeLog, at: stamp() },
      ]);
      started = true;
    }
    // The classifier is a short call with its own timeout, and nothing watches it.
    if (role !== "classifier") {
      const env = request.baseEnv ?? process.env;
      overseer = startOverseer({
        agent,
        record,
        answersAsks: role === "builder",
        deniesAsks: isPlanWriter(role),
        classify: request.classify ?? classifierRunner(request),
        ticket: request.ticket ?? request.prompt,
        silenceMs: request.silenceMs ?? silenceLimitMs(role, env),
        askTimeoutMs: askTimeoutMs(env),
        loopMs: loopIntervalMs(env),
        capMs: request.capMs ?? capMs(env),
        probe: request.probe ?? psProbe,
        kill:
          request.kill ??
          ((pid) => {
            try {
              process.kill(pid, "SIGKILL");
            } catch {}
          }),
      });
    }
    request.onStart?.(agent, session);
    agent.write({ type: "user", message: { role: "user", content: request.prompt } });
    const exit = await agent.exited;
    if (exit.stderr.trim() !== "")
      record(JSON.stringify({ type: "werk_stderr", text: exit.stderr }));
    pipeline.write([
      {
        type: "step_ended",
        run: request.run,
        stepId: session,
        at: stamp(),
        wallMs: now().getTime() - startedAt,
        // The kill after a result ends a finished run with no code, which is not a failure.
        result: exit.code === 0 || stoppedAfterResult ? "ok" : "failed",
        cost,
      },
    ]);
    const cancelled = overseer?.cancelled();
    const loopReason = overseer?.loopReason();
    return {
      session,
      exit,
      logPath,
      ...(cancelled ? { cancelled } : {}),
      ...(loopReason ? { loopReason } : {}),
    };
  } finally {
    overseer?.stop();
    if (board && started) board.write([{ type: "session_ended", session, at: stamp() }]);
    if (scratch) rmSync(scratch.root, { recursive: true, force: true });
  }
}
