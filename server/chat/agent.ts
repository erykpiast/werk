// One Claude Code process: its input as JSON lines, its output as lines, its exit.
// See #chat-agent-process.
import { delimiter } from "node:path";

export type Exit = { code: number | null; stderr: string };

export type Agent = {
  /** The process id of the agent, or undefined when the program was not found. */
  pid: number | undefined;
  /** Writes one JSON line to the agent's input. */
  write: (message: unknown) => void;
  /** Stops the agent on purpose. */
  stop: () => void;
  /** Resolves after the agent ended and every output line was handed to `onLine`. */
  exited: Promise<Exit>;
};

/** Starts the program `claude`, found on the given search list, in the given folder. */
export function startAgent(options: {
  args: string[];
  env: Record<string, string>;
  cwd: string;
  onLine: (line: string) => void;
}): Agent {
  const program = Bun.which("claude", { PATH: options.env.PATH ?? "" });
  if (program === null) {
    const searched = (options.env.PATH ?? "").split(delimiter).length;
    const stderr = `werk: the program claude is not on the program search list (${searched} folders). Install Claude Code and sign in.`;
    return {
      pid: undefined,
      write() {},
      stop() {},
      exited: Promise.resolve({ code: 127, stderr }),
    };
  }
  const proc = Bun.spawn([program, ...options.args], {
    cwd: options.cwd,
    env: options.env,
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
  });

  const readOut = async () => {
    const decoder = new TextDecoder();
    let buffer = "";
    for await (const chunk of proc.stdout) {
      buffer += decoder.decode(chunk, { stream: true });
      let at = buffer.indexOf("\n");
      while (at >= 0) {
        const line = buffer.slice(0, at).trim();
        buffer = buffer.slice(at + 1);
        if (line !== "") options.onLine(line);
        at = buffer.indexOf("\n");
      }
    }
    if (buffer.trim() !== "") options.onLine(buffer.trim());
  };

  const exited = Promise.all([readOut(), new Response(proc.stderr).text(), proc.exited]).then(
    ([, stderr, code]) => ({ code, stderr }),
  );
  return {
    pid: proc.pid,
    write(message) {
      try {
        proc.stdin.write(`${JSON.stringify(message)}\n`);
        void proc.stdin.flush();
      } catch {}
    },
    stop() {
      try {
        proc.stdin.end();
      } catch {}
      proc.kill();
    },
    exited,
  };
}
