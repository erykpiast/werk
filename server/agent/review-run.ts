// The detached process of one review: starts the reviewer agent, sends it the prompt, denies every
// permission ask at once and writes every line of the agent to the output file. See #map-review-start
// and #map-review-asks. It takes one JSON argument: { args, cwd, prompt, output }.
import { appendFileSync } from "node:fs";
import { startAgent } from "../chat/agent";

type Job = { args: string[]; cwd: string; prompt: string; output: string };

const job = JSON.parse(process.argv[2] ?? "{}") as Job;
const note = (line: string) => appendFileSync(job.output, `${line}\n`);

const agent = startAgent({
  args: job.args,
  env: process.env as Record<string, string>,
  cwd: job.cwd,
  onLine(line) {
    note(line);
    let parsed:
      | { type?: string; request_id?: string; request?: { tool_name?: string } }
      | undefined;
    try {
      parsed = JSON.parse(line);
    } catch {}
    if (parsed?.type === "control_request" && parsed.request_id !== undefined) {
      agent.write({
        type: "control_response",
        response: {
          subtype: "success",
          request_id: parsed.request_id,
          response: {
            behavior: "deny",
            message: "A reviewer runs with no person to answer an ask.",
          },
        },
      });
      note(
        JSON.stringify({
          type: "werk_denied",
          request_id: parsed.request_id,
          tool: parsed.request?.tool_name,
        }),
      );
    } else if (parsed?.type === "result") {
      agent.stop();
    }
  },
});
agent.write({ type: "user", message: { role: "user", content: job.prompt } });
const exit = await agent.exited;
if (exit.stderr.trim() !== "") note(JSON.stringify({ type: "werk_stderr", text: exit.stderr }));
note(JSON.stringify({ type: "werk_exit", code: exit.code }));
process.exit(0);
