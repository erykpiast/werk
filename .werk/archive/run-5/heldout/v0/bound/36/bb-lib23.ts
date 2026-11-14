// Helpers of the chat-agent steps: a project with its own decided cards, a server with the fake agent first on the path, and the launch record.
import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { appCopy, killTree, tokenOf, waitListening } from "./bb-lib.ts";
import { check, cleanEnv, finish, need, plugin, project, type Project, root, tmp } from "./zz-lib.ts";

export { appCopy, check, finish, killTree, need, project, root, tmp, tokenOf, waitListening };
export type { Project };

const fakeBin = join(root, "tests", "fake-agent", "bin");

/** A card with a title of my own, decided by me. */
export function rule(p: Project, id: string, title: string, parent: string, decided = true): void {
	need(p.werk("add", id, "--title", title, "--parent", parent, "--who", "me").code === 0, `add ${id}`);
	need(p.werk("accept", id, "--actor", "you").code === 0, `accept ${id}`);
	if (!decided) return;
	need(p.werk("kill", id, "--form", "revisit").code === 0, `kill ${id}`);
	const s = p.werk("status", id, "decided");
	need(s.code === 0, `decide ${id}: ${s.all}`);
}

export type Script = { roles: { chat: { replies: unknown[][] } } };

/** A chat reply that has the agent run a command, then answers in text. */
export function replyRunning(...commands: string[]): unknown[] {
	const ev = (e: Record<string, unknown>) => ({ event: { session_id: "sess-1", ...e } });
	return [
		ev({ type: "system", subtype: "init" }),
		...commands.map((command) => ({ run: { command } })),
		ev({ type: "assistant", message: { id: "m1", content: [{ type: "text", text: "ok" }] } }),
		ev({ type: "result", subtype: "success", duration_ms: 10, total_cost_usd: 0.01, usage: { output_tokens: 3 } }),
	];
}

export type Rec = { kind: string; role: string; launch: number; [k: string]: unknown };

export type Chat = {
	url: string;
	proc: ChildProcess;
	output(): string;
	userDir: string;
	send(message: string): Promise<void>;
	record(): Rec[];
	waitRecord(pred: (r: Rec) => boolean, ms?: number): Promise<Rec | undefined>;
};

/** Starts this checkout's werk server (or an app copy's, in dev mode) with the fake agent as `claude`, and returns a handle on its first project. */
export async function startChat(opts: {
	entry: string;
	cwd: string;
	home: string;
	dev?: boolean;
	preload?: boolean;
	script: Script;
}): Promise<Chat> {
	const scriptPath = join(tmp("bb-script-"), "script.json");
	writeFileSync(scriptPath, JSON.stringify(opts.script));
	const env = cleanEnv({
		WERK_USER_DIR: opts.home,
		WERK_OPEN: "true",
		WERK_FAKE_SCRIPT: scriptPath,
		PATH: [fakeBin, ...(process.env.PATH ?? "").split(delimiter)].join(delimiter),
		...(opts.dev ? { WERK_DEV: "1" } : {}),
		...(opts.preload === false ? {} : { BUN_OPTIONS: `--preload ${plugin}` }),
	});
	const proc = spawn("bun", [opts.entry, "serve", "--port", "0"], { cwd: opts.cwd, env, stdio: ["ignore", "pipe", "pipe"] });
	let output = "";
	proc.stdout?.on("data", (c) => (output += c));
	proc.stderr?.on("data", (c) => (output += c));
	const s = { proc, port: 0, url: "", output: () => output };
	await waitListening(s);
	const list = (await (await fetch(`${s.url}/projects`)).json()) as { name: string; path: string }[];
	const entry = list[0];
	need(entry, "the server holds no project");
	const base = `${s.url}/p/${encodeURIComponent(entry?.name ?? "")}`;
	const token = tokenOf(await (await fetch(`${base}/map`)).text()) ?? "";
	let n = 0;
	const recordFile = `${scriptPath}.launches.jsonl`;
	const record = (): Rec[] =>
		existsSync(recordFile)
			? readFileSync(recordFile, "utf8")
					.split("\n")
					.filter(Boolean)
					.map((l) => JSON.parse(l) as Rec)
			: [];
	return {
		url: s.url,
		proc,
		output: () => output,
		userDir: opts.home,
		record,
		async send(message: string) {
			const r = await fetch(`${base}/api/chat`, {
				method: "POST",
				headers: { "x-werk-token": token, "content-type": "application/json" },
				body: JSON.stringify({ turn: `t${++n}`, message }),
			});
			need(r.status === 202, `the chat accepts the message: ${r.status} ${await r.text()}`);
		},
		async waitRecord(pred, ms = 20000) {
			const end = Date.now() + ms;
			while (Date.now() < end) {
				const hit = record().find(pred);
				if (hit) return hit;
				await Bun.sleep(50);
			}
			return undefined;
		},
	};
}

/** The text after `--append-system-prompt` in a launch record. */
export function appended(r: Rec): string | undefined {
	const args = r.args as string[];
	const at = args.indexOf("--append-system-prompt");
	return at < 0 ? undefined : args[at + 1];
}

export const instructionsText = () => readFileSync(join(root, "src", "agents", "instructions.md"), "utf8").trim();
export { existsSync, mkdirSync, readFileSync, writeFileSync, join };
