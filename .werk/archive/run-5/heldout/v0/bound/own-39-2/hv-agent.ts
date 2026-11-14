// A stand-in for the agent program, for the held-out tests of the chat pane.
// HV_AGENT_CFG names a JSON file: { launches: [ { crashOnMessage?: string, slow?: boolean } ] }, one entry per launch.
// Every launch and every message is recorded in `<cfg>.rec.jsonl`.
import { appendFileSync, existsSync, readFileSync } from "node:fs";

const cfgPath = process.env.HV_AGENT_CFG as string;
const rec = `${cfgPath}.rec.jsonl`;
const cfg = JSON.parse(readFileSync(cfgPath, "utf8")) as { launches?: Record<string, unknown>[] };
const before = existsSync(rec) ? readFileSync(rec, "utf8").split("\n").filter((l) => l.startsWith('{"kind":"launch"')).length : 0;
const number = before + 1;
const mine = (cfg.launches ?? [])[number - 1] ?? {};
appendFileSync(
	rec,
	`${JSON.stringify({ kind: "launch", number, role: process.env.WERK_AGENT_ROLE, args: process.argv.slice(2) })}\n`,
);
const session = `hv-session-${number}`;
const out = (value: unknown) => process.stdout.write(`${JSON.stringify(value)}\n`);
const stream = (event: unknown) => out({ type: "stream_event", event, session_id: session });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let count = 0;
async function reply(text: string) {
	count++;
	const id = `m${number}-${count}`;
	out({ type: "system", subtype: "init", session_id: session });
	stream({ type: "message_start", message: { id } });
	stream({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
	stream({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Streamed one " } });
	await sleep(mine.slow ? 3000 : 20);
	stream({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "streamed two" } });
	await sleep(mine.slow ? 3000 : 20);
	out({ type: "assistant", message: { id, content: [{ type: "text", text: `Finished **block ${count}** for ${text}` }] } });
	out({ type: "result", subtype: "success", is_error: false, duration_ms: 6200, total_cost_usd: 0.031, session_id: session });
}

let buffer = "";
for await (const chunk of Bun.stdin.stream()) {
	buffer += new TextDecoder().decode(chunk);
	for (let at = buffer.indexOf("\n"); at >= 0; at = buffer.indexOf("\n")) {
		const line = buffer.slice(0, at);
		buffer = buffer.slice(at + 1);
		if (line.trim() === "") continue;
		appendFileSync(rec, `${JSON.stringify({ kind: "message", number, line })}\n`);
		if (typeof mine.crashOnMessage === "string") {
			process.stderr.write(`${mine.crashOnMessage}\n`);
			process.exit(1);
		}
		let text = "";
		try {
			text = JSON.parse(line).message.content[0].text;
		} catch {}
		await reply(text);
	}
}
