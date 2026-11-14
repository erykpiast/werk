// A scripted stand-in for Claude Code. It reads user messages as JSON lines and replies with
// stream-json lines. Control comes from files in $FAKE_DIR, never from the product.
import { appendFileSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.env.FAKE_DIR as string;
const args = process.argv.slice(2);
const launchFile = join(dir, "launches.jsonl");
appendFileSync(launchFile, `${JSON.stringify(args)}\n`);
const launch = readFileSync(launchFile, "utf8").split("\n").filter(Boolean).length;
const resumeAt = args.indexOf("--resume");
const resumed = resumeAt >= 0 ? args[resumeAt + 1] : undefined;

if (resumed !== undefined && existsSync(join(dir, "resume-fails"))) {
  process.stderr.write(`No conversation found with session ID: ${resumed}\n`);
  process.exit(1);
}

const session = resumed ?? `${process.env.FAKE_SESSION ?? "sess"}-${launch}`;
const out = (event: unknown) => process.stdout.write(`${JSON.stringify(event)}\n`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const stream = (event: unknown) => out({ type: "stream_event", session_id: session, event });
let counter = 0;

async function reply(text: string) {
  counter += 1;
  const id = `msg_${launch}_${counter}`;
  out({ type: "system", subtype: "init", session_id: session });
  stream({ type: "message_start", message: { id, usage: { output_tokens: 1 } } });
  stream({ type: "content_block_start", index: 0, content_block: { type: "text" } });
  stream({ type: "content_block_delta", index: 0, delta: { text: "Tok1 " } });
  if (text.includes("Summarise the open cards")) {
    while (!existsSync(join(dir, "release"))) await sleep(30);
    rmSync(join(dir, "release"), { force: true });
  }
  stream({ type: "content_block_delta", index: 0, delta: { text: "tok2" } });
  if (existsSync(join(dir, "tool-state"))) {
    stream({ type: "content_block_start", index: 1, content_block: { type: "tool_use" } });
  }
  stream({ type: "message_delta", usage: { output_tokens: 7 } });
  const content: unknown[] = [{ type: "text", text: "Tok1 tok2" }];
  const withTool = existsSync(join(dir, "use-tool"));
  if (withTool) content.push({ type: "tool_use", id: `tool_${counter}`, name: "Read", input: { file_path: "x" } });
  out({ type: "assistant", session_id: session, message: { id, content } });
  if (withTool) {
    out({
      type: "user",
      session_id: session,
      message: { content: [{ type: "tool_result", tool_use_id: `tool_${counter}`, content: "file body" }] },
    });
    const id2 = `${id}b`;
    out({ type: "assistant", session_id: session, message: { id: id2, content: [{ type: "text", text: "Done reading" }] } });
  }
  out({ type: "result", session_id: session, duration_ms: 1234, total_cost_usd: 0.02, is_error: false });
}

async function spontaneous() {
  const id = `msg_spont_${launch}`;
  out({ type: "assistant", session_id: session, message: { id, content: [{ type: "text", text: "Unasked note" }] } });
}

setInterval(() => {
  if (existsSync(join(dir, "exit"))) {
    rmSync(join(dir, "exit"), { force: true });
    writeFileSync(join(dir, "exited"), "");
    process.stderr.write("fake agent: exiting on its own\n");
    process.exit(3);
  }
  if (existsSync(join(dir, "spont"))) {
    rmSync(join(dir, "spont"), { force: true });
    void spontaneous();
  }
}, 30);

let buffer = "";
let chain = Promise.resolve();
process.stdin.on("data", (chunk) => {
  buffer += chunk.toString();
  let at = buffer.indexOf("\n");
  while (at >= 0) {
    const line = buffer.slice(0, at);
    buffer = buffer.slice(at + 1);
    at = buffer.indexOf("\n");
    if (line.trim() === "") continue;
    appendFileSync(join(dir, "inputs.jsonl"), `${JSON.stringify({ launch, line: JSON.parse(line) })}\n`);
    const parsed = JSON.parse(line);
    if (parsed.type !== "user") continue;
    const content = parsed.message.content as string;
    chain = chain.then(() => reply(content));
  }
});
process.stdin.on("end", () => process.exit(0));
