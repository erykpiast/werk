// Starts the browser test server: a real werk server on a copy of the fixture project, in dev mode.
// It refuses when the fake agent is not first on PATH. See #how-test-browser.
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
// The folder is named by the port, so a browser test can append to the log as the command line does.
export const projectDir = (port: string) => join(tmpdir(), `werk-e2e-project-${port}`);
const project = projectDir(port);
rmSync(project, { recursive: true, force: true });
mkdirSync(project);
mkdirSync(join(project, ".werk"));
cpSync(join(root, "e2e", "fixture", "log.jsonl"), join(project, ".werk", "log.jsonl"));
writeFileSync(join(project, ".werk", ".gitignore"), "*\n!.gitignore\n!log.jsonl\n");

// The chat agent is the fake one. Reply 1 ends at once with a code fence. Reply 2 streams and never
// ends, so a test sees the header while it runs. Reply 3 answers the interrupt.
const scripts = mkdtempSync(join(tmpdir(), "werk-e2e-script-"));
const scriptPath = join(scripts, "script.json");
const sid = { session_id: "e2e-session" };
const stream = (event: unknown) => ({ type: "stream_event", ...sid, event });
const result = { type: "result", ...sid, is_error: false, duration_ms: 2000, total_cost_usd: 0.04 };
const fence = "Here is code:\n\n```ts\nconst answer = 42;\n```";
const replies = [
  [
    stream({ type: "message_start", message: { id: "m1", usage: { output_tokens: 1 } } }),
    stream({ type: "content_block_start", index: 0, content_block: { type: "text" } }),
    stream({ type: "content_block_delta", index: 0, delta: { text: "Here is code:" } }),
    { type: "assistant", ...sid, message: { id: "m1", content: [{ type: "text", text: fence }] } },
    result,
  ],
  [
    stream({ type: "message_start", message: { id: "m2", usage: { output_tokens: 7 } } }),
    stream({ type: "content_block_start", index: 0, content_block: { type: "text" } }),
    stream({ type: "content_block_delta", index: 0, delta: { text: "Working" } }),
  ],
  [result],
];
writeFileSync(
  scriptPath,
  JSON.stringify({
    roles: { chat: { replies: replies.map((reply) => reply.map((event) => ({ event }))) } },
  }),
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
