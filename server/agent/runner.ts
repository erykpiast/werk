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
import { agentArgs, agentEnv, type Env, getsInstructions, type Role } from "./run-policy";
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
  /** Answers a permission ask that a builder's engine could not settle. No answer means deny. */
  onAsk?: (ask: { tool: string; input: unknown }) => Promise<{ allow: boolean; message?: string }>;
  /** Sees every stream line as it arrives. */
  onLine?: (line: string) => void;
  /** Gets the live agent right after it starts, for an overseer that must stop it. */
  onStart?: (agent: Agent, session: string) => void;
  now?: () => Date;
};

export type RunResult = { session: string; exit: Exit; logPath: string };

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
    { type: "step_started", run: request.run, stepId: session, step: role, at: stamp() },
  ]);

  let cost = NO_COST;
  let started = false;
  try {
    const agent: Agent = startAgent({
      args: agentArgs(role, config.args, request.model),
      env: config.env,
      cwd: request.cwd,
      onLine(line) {
        record(line);
        request.onLine?.(line);
        const spent = costOfLine(line);
        if (spent) cost = spent;
        let parsed: { type?: string; request_id?: string; request?: unknown } | undefined;
        try {
          parsed = JSON.parse(line);
        } catch {}
        if (parsed?.type === "control_request" && parsed.request_id !== undefined) {
          void answerAsk(agent, parsed, request, record);
        } else if (parsed?.type === "result") {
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
        result: exit.code === 0 ? "ok" : "failed",
        cost,
      },
    ]);
    return { session, exit, logPath };
  } finally {
    if (board && started) board.write([{ type: "session_ended", session, at: stamp() }]);
    if (scratch) rmSync(scratch.root, { recursive: true, force: true });
  }
}

/** A judge never reaches this: the runtime refuses its calls. Every other role gets the callback or a deny. */
async function answerAsk(
  agent: Agent,
  parsed: { request_id?: string; request?: unknown },
  request: RunRequest,
  record: (line: string) => void,
): Promise<void> {
  const call = (parsed.request ?? {}) as { tool_name?: string; input?: unknown };
  let verdict: { allow: boolean; message?: string } = {
    allow: false,
    message: "No verdict: an ask that nobody answers is denied.",
  };
  if (request.onAsk) {
    try {
      verdict = await request.onAsk({ tool: call.tool_name ?? "", input: call.input });
    } catch {}
  }
  agent.write({
    type: "control_response",
    response: {
      subtype: "success",
      request_id: parsed.request_id,
      response: verdict.allow
        ? { behavior: "allow", updatedInput: call.input ?? {} }
        : { behavior: "deny", message: verdict.message ?? "denied" },
    },
  });
  record(
    JSON.stringify({
      type: "werk_answer",
      request_id: parsed.request_id,
      tool: call.tool_name,
      behavior: verdict.allow ? "allow" : "deny",
      message: verdict.message,
    }),
  );
}
