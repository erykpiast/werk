// Starts the browser test server: a real werk server on a copy of the fixture project, in dev mode.
// It refuses when the fake agent is not first on PATH. See #how-test-browser.
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assertFakeFirst } from "../test/clean-env";

const root = join(import.meta.dirname, "..");
const fakeDir = join(root, "test", "fake-bin");
try {
  assertFakeFirst(process.env.PATH, fakeDir);
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}

const port = process.argv[2] ?? "5199";
// With "empty", the folder holds no map, so werk creates a new project there.
const empty = process.argv[3] === "empty";
// The folder is named by the port, so a browser test can append to the log as the command line does.
export const projectDir = (port: string) => join(tmpdir(), `werk-e2e-project-${port}`);
const project = projectDir(port);
rmSync(project, { recursive: true, force: true });
mkdirSync(project);
if (!empty) {
  mkdirSync(join(project, ".werk"));
  cpSync(join(root, "e2e", "fixture", "log.jsonl"), join(project, ".werk", "log.jsonl"));
  cpSync(join(root, "e2e", "fixture", "board.jsonl"), join(project, ".werk", "board.jsonl"));
  writeFileSync(join(project, ".werk", ".gitignore"), "*\n!.gitignore\n!log.jsonl\n!board.jsonl\n");
}

// The chat agent is the fake one. Reply 1 ends at once with a code fence. Reply 4 streams and never
// ends, so a test sees the header while it runs. Reply 5 answers the interrupt.
// The folder is named by the port too, so a browser test can read the launch record beside the script.
const scriptFolder = (port: string) => join(tmpdir(), `werk-e2e-script-${port}`);
const scripts = scriptFolder(port);
rmSync(scripts, { recursive: true, force: true });
mkdirSync(scripts);
const scriptPath = join(scripts, "script.json");
const sid = { session_id: "e2e-session" };
const stream = (event: unknown) => ({ type: "stream_event", ...sid, event });
const result = { type: "result", ...sid, is_error: false, duration_ms: 2000, total_cost_usd: 0.04 };
const fence = "Here is code:\n\n```ts\nconst answer = 42;\n```";
const asks = (prefix: string): unknown[] => [
  {
    ask: {
      id: `${prefix}-call`,
      tool: "Bash",
      input: { command: "curl example.com" },
      reason: "A network call",
      suggestions: [
        {
          type: "addRules",
          rules: [{ toolName: "Bash", ruleContent: "curl:*" }],
          behavior: "allow",
          destination: "session",
        },
      ],
    },
  },
  {
    ask: {
      id: `${prefix}-form`,
      tool: "AskUserQuestion",
      input: {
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
        ],
      },
    },
  },
];
const working = [
  stream({ type: "message_start", message: { id: "m2", usage: { output_tokens: 7 } } }),
  stream({ type: "content_block_start", index: 0, content_block: { type: "text" } }),
  stream({ type: "content_block_delta", index: 0, delta: { text: "Working" } }),
];
const replies: unknown[][] = [
  [
    stream({ type: "message_start", message: { id: "m1", usage: { output_tokens: 1 } } }),
    stream({ type: "content_block_start", index: 0, content_block: { type: "text" } }),
    stream({ type: "content_block_delta", index: 0, delta: { text: "Here is code:" } }),
    { type: "assistant", ...sid, message: { id: "m1", content: [{ type: "text", text: fence }] } },
    result,
  ],
  asks("e2e"),
  // Reply 3 ends the turn that waits on the questions, after an interrupt.
  [result],
  working,
  [result],
  // Replies 6 to 9 serve the principle checks: a running turn, then an open question. Replies 10
  // and 11 crash the agent, so the pane shows the dead mark.
  working,
  [result],
  asks("principles"),
  [result],
  [{ crash: true }],
  [{ crash: true }],
];
const step = (item: unknown) =>
  "ask" in (item as object) || "crash" in (item as object) ? item : { event: item };
writeFileSync(
  scriptPath,
  JSON.stringify({ roles: { chat: { replies: replies.map((reply) => reply.map(step)) } } }),
);

const proc = Bun.spawn(
  [process.execPath, join(root, "server", "cli", "main.ts"), "serve", "--dev", "--port", port],
  {
    cwd: project,
    env: { ...process.env, WERK_AGENT_SCRIPT: scriptPath },
    stdio: ["inherit", "inherit", "inherit"],
  },
);
const stop = () => proc.kill();
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
const code = await proc.exited;
rmSync(project, { recursive: true, force: true });
rmSync(scripts, { recursive: true, force: true });
process.exit(code);
