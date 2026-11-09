// The script player of the fake agent (see test/fake-bin/claude).
// The script is a JSON file: { "roles": { "<role>": { "replies": [[step, ...], ...], "exit": 0 } } }.
// A step is { event }, { edit: { path, content } },
// { ask: { id, tool, input, reason, suggestions } } (a permission question: the answer goes to the
// launch record and the call's result is printed when it arrives),
// { run: { command } } (a shell command run as the agent, whose result goes to the launch record)
// { stderr: "text" } (text on the agent's error output), { sleep: ms } (a pause between two steps) or { crash: true }.
// A role with "hang": true never exits by itself, not even when its input closes; only a kill ends it.
// Every launch and every message is appended to a launch record beside the script.
import {
  appendFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

type Step =
  | { event: unknown }
  | { edit: { path: string; content: string } }
  | {
      ask: {
        id: string;
        tool?: string;
        input?: unknown;
        reason?: string;
        suggestions?: unknown[];
      };
    }
  | { run: { command: string } }
  | { stderr: string }
  | { sleep: number }
  | { crash: true };

type RoleScript = { replies: Step[][]; exit?: number; hang?: boolean };
type Script = { roles: Record<string, RoleScript> };

/** The part of the launch environment that a test checks: the role, the token settings and the search list. */
function launchEnv(): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { PATH: process.env.PATH };
  for (const name of Object.keys(process.env)) {
    if (name.startsWith("WERK_")) env[name] = process.env[name];
  }
  return env;
}

/** The launch record sits beside the script, one JSON line per launch or message. */
export function recordPath(scriptPath: string): string {
  return `${scriptPath}.launches.jsonl`;
}

function fail(message: string): never {
  console.error(`fake agent: ${message}`);
  process.exit(1);
}

function emit(event: unknown): void {
  process.stdout.write(`${JSON.stringify(event)}\n`);
}

/** Resolves a path through its deepest existing part, so a link out of the folder shows. */
function resolveThroughLinks(path: string): string {
  const tail: string[] = [];
  let current = path;
  while (true) {
    let exists = true;
    try {
      lstatSync(current);
    } catch {
      exists = false;
    }
    if (exists) {
      try {
        return join(realpathSync(current), ...tail.reverse());
      } catch {
        return fail(`edit path ${path} goes through a link that leads nowhere`);
      }
    }
    const parent = dirname(current);
    if (parent === current) return path;
    tail.push(current.slice(parent.length + 1));
    current = parent;
  }
}

function checkEdit(root: string, path: string): string {
  const target = resolveThroughLinks(resolve(root, path));
  const rel = relative(root, target);
  if (rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    return fail(`edit path ${path} leads outside the start folder`);
  }
  return target;
}

function messageText(line: string): string {
  try {
    const parsed = JSON.parse(line);
    const content = parsed?.message?.content;
    if (typeof content === "string") return content;
    if (Array.isArray(content)) {
      return content.map((part: { text?: string }) => part.text ?? "").join("");
    }
  } catch {}
  return line;
}

export async function runFakeAgent(): Promise<void> {
  const scriptPath = process.env.WERK_AGENT_SCRIPT as string;
  const role = process.env.WERK_AGENT_ROLE as string;
  const root = realpathSync(process.cwd());
  if (!existsSync(scriptPath)) fail(`script ${scriptPath} does not exist`);
  const script = JSON.parse(readFileSync(scriptPath, "utf8")) as Script;
  const roleScript = script.roles?.[role];
  if (!roleScript) fail(`the script has no role ${role}`);
  const replies = roleScript.replies ?? [];
  const exitCode = roleScript.exit ?? 0;
  const record = recordPath(scriptPath);

  const previous = existsSync(record)
    ? readFileSync(record, "utf8")
        .split("\n")
        .filter((l) => l.trim() !== "")
        .map((l) => JSON.parse(l) as { type: string; role: string })
        .filter((r) => r.type === "launch" && r.role === role).length
    : 0;
  const launch = previous + 1;
  appendFileSync(
    record,
    `${JSON.stringify({ type: "launch", role, launch, args: process.argv.slice(2), env: launchEnv() })}\n`,
  );

  const isChat = role === "chat";
  const open = new Set<string>();
  let played = 0;

  const settle = (id: string, denied: boolean, message = "denied") => {
    open.delete(id);
    emit({
      type: "user",
      message: {
        role: "user",
        content: [
          {
            type: "tool_result",
            tool_use_id: id,
            content: denied ? message : "ok",
            is_error: denied,
          },
        ],
      },
    });
  };

  const play = (index: number) => {
    const reply = replies[index];
    if (!reply)
      fail(`role ${role} has ${replies.length} replies, none left for reply ${index + 1}`);
    // Check every edit first, so a failing launch writes nothing.
    const targets = new Map<Step, string>();
    for (const step of reply) {
      if ("edit" in step) targets.set(step, checkEdit(root, step.edit.path));
    }
    for (const step of reply) {
      if ("event" in step) emit(step.event);
      else if ("edit" in step) {
        const target = targets.get(step) as string;
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, step.edit.content);
      } else if ("ask" in step) {
        open.add(step.ask.id);
        emit({
          type: "control_request",
          request_id: step.ask.id,
          request: {
            subtype: "can_use_tool",
            tool_name: step.ask.tool ?? "Bash",
            input: step.ask.input ?? {},
            ...(step.ask.reason === undefined ? {} : { decision_reason: step.ask.reason }),
            ...(step.ask.suggestions === undefined
              ? {}
              : { permission_suggestions: step.ask.suggestions }),
          },
        });
      } else if ("run" in step) {
        const ran = Bun.spawnSync(["sh", "-c", step.run.command], { cwd: process.cwd() });
        appendFileSync(
          record,
          `${JSON.stringify({
            type: "run",
            role,
            launch,
            command: step.run.command,
            code: ran.exitCode,
            out: ran.stdout.toString(),
            err: ran.stderr.toString(),
          })}\n`,
        );
      } else if ("sleep" in step) {
        Bun.sleepSync(step.sleep);
      } else if ("stderr" in step) {
        process.stderr.write(step.stderr);
      } else if ("crash" in step) {
        process.exit(1);
      }
    }
  };

  const finish = (): void => {
    if (roleScript.hang) {
      setInterval(() => {}, 1 << 30);
      return;
    }
    for (const id of [...open]) settle(id, true);
    process.exit(exitCode);
  };

  const handle = (line: string): boolean => {
    let parsed:
      | {
          type?: string;
          response?: {
            request_id?: string;
            response?: { behavior?: string; message?: string; updatedPermissions?: unknown };
          };
        }
      | undefined;
    try {
      parsed = JSON.parse(line);
    } catch {}
    if (parsed?.type === "control_response") {
      const id = parsed.response?.request_id;
      if (id && open.has(id)) {
        const answer = parsed.response?.response;
        appendFileSync(
          record,
          `${JSON.stringify({
            type: "answer",
            role,
            launch,
            id,
            behavior: answer?.behavior,
            message: answer?.message,
            updatedPermissions: answer?.updatedPermissions,
          })}\n`,
        );
        settle(id, answer?.behavior !== "allow", answer?.message);
      }
      return !isChat && played > 0 && open.size === 0;
    }
    appendFileSync(
      record,
      `${JSON.stringify({ type: "message", role, launch, text: messageText(line) })}\n`,
    );
    if (!isChat && played > 0) return false;
    play(isChat ? played : launch - 1);
    played++;
    return !isChat && open.size === 0;
  };

  const decoder = new TextDecoder();
  let buffer = "";
  for await (const chunk of Bun.stdin.stream()) {
    buffer += decoder.decode(chunk, { stream: true });
    let nl = buffer.indexOf("\n");
    while (nl >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (line !== "" && handle(line)) finish();
      nl = buffer.indexOf("\n");
    }
  }
  if (buffer.trim() !== "" && handle(buffer.trim())) finish();
  if (!isChat && played === 0) fail(`role ${role} got no message on its input`);
  finish();
}
