// Helpers of the composer tests (v0/30): a copy of $WERK_BASE, this checkout's server with the fake agent first on the search list.
// Node modules only, so the browser runner can load it.
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const ENTRY = join(ROOT, "src", "cli", "werk.ts");
const FAKE_BIN = join(ROOT, "tests", "fake-agent", "bin");

type Step = { event: Record<string, unknown> };
const ev = (value: Record<string, unknown>): Step => ({ event: { session_id: "sess-1", ...value } });
const part = (inner: Record<string, unknown>): Step => ev({ type: "stream_event", event: inner });

/** One streamed reply of the fake chat agent; the init event lists the commands. */
export function reply(text: string, commands?: string[]): Step[] {
	return [
		ev({ type: "system", subtype: "init", ...(commands ? { slash_commands: commands } : {}) }),
		part({ type: "message_start", message: { id: "m1", usage: {} } }),
		part({ type: "content_block_start", index: 0, content_block: { type: "text" } }),
		part({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text } }),
		part({ type: "message_delta", usage: { output_tokens: 7 } }),
		ev({ type: "assistant", message: { id: "m1", content: [{ type: "text", text }] } }),
		part({ type: "message_stop" }),
		ev({ type: "result", subtype: "success", duration_ms: 900, total_cost_usd: 0.01, usage: { output_tokens: 7 } }),
	];
}

export type Site = {
	dir: string;
	url: string;
	name: string;
	scriptPath: string;
	mapLog: string;
	werk(...args: string[]): void;
	messages(): { kind: string; message?: unknown }[];
	stop(): Promise<void>;
};

function freshEnv(base: string): NodeJS.ProcessEnv {
	const env: NodeJS.ProcessEnv = {};
	for (const [k, v] of Object.entries(process.env)) {
		if (["WERK_", "CLAUDE", "ANTHROPIC_", "GIT_"].some((p) => k.startsWith(p))) continue;
		env[k] = v;
	}
	env.HOME = join(base, "home");
	env.PATH = [FAKE_BIN, ...(process.env.PATH ?? "").split(delimiter)].join(delimiter);
	env.WERK_USER_DIR = mkdtempSync(join(tmpdir(), "werk-hm-user-"));
	env.WERK_OPEN = "true";
	return env;
}

/** Copies $WERK_BASE, runs the `before` hook (cards), starts the server on port 0 with a script of fake replies. */
export async function boot(replies: Step[][], before?: (werk: Site["werk"]) => void): Promise<Site> {
	const baseSrc = process.env.WERK_BASE;
	if (!baseSrc || !existsSync(join(baseSrc, ".git"))) throw new Error("WERK_BASE is not a base project");
	const parent = realpathSync(mkdtempSync(join(tmpdir(), "werk-hm-")));
	const dir = join(parent, "proj");
	cpSync(baseSrc, dir, { recursive: true });
	const env = freshEnv(parent);
	const scriptPath = join(parent, "fake-agent-script.json");
	writeFileSync(scriptPath, JSON.stringify({ roles: { chat: { replies } } }));
	env.WERK_FAKE_SCRIPT = scriptPath;
	const werk = (...args: string[]) => {
		const r = spawnSync("bun", [ENTRY, ...args], { cwd: dir, env, encoding: "utf8" });
		if (r.status !== 0) throw new Error(`werk ${args.join(" ")} failed: ${r.stdout}${r.stderr}`);
	};
	before?.(werk);
	const child: ChildProcess = spawn("bun", [ENTRY, "serve", "--port", "0"], { cwd: dir, env, stdio: ["ignore", "pipe", "pipe"] });
	let output = "";
	let port = 0;
	const onData = (c: Buffer) => {
		output += c.toString();
		const m = output.match(/serves on http:\/\/127\.0\.0\.1:(\d+)/);
		if (m) port = Number(m[1]);
	};
	child.stdout?.on("data", onData);
	child.stderr?.on("data", onData);
	const t0 = Date.now();
	while (!port && Date.now() - t0 < 30000 && child.exitCode === null) await new Promise((r) => setTimeout(r, 50));
	if (!port) {
		child.kill("SIGKILL");
		throw new Error(`werk serve did not start: ${output}`);
	}
	const mapLog = join(dir, ".werk", "log.jsonl");
	return {
		dir,
		url: `http://127.0.0.1:${port}`,
		name: "proj",
		scriptPath,
		mapLog,
		werk,
		messages() {
			const rec = `${scriptPath}.launches.jsonl`;
			if (!existsSync(rec)) return [];
			return readFileSync(rec, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((r) => r.kind === "message");
		},
		async stop() {
			if (child.exitCode !== null) return;
			const ended = new Promise((r) => child.once("exit", r));
			child.kill("SIGTERM");
			await Promise.race([ended, new Promise((r) => setTimeout(r, 4000))]);
			if (child.exitCode === null) child.kill("SIGKILL");
		},
	};
}

export const PNG_BYTES = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3];

/** Pastes one file (type image/png) into the composer, as a person pastes a screenshot. */
export async function paste(page: import("@playwright/test").Page, name: string, data: number[] | string) {
	await page.getByLabel("Message").evaluate(
		(box, [fileName, bytes]) => {
			const transfer = new DataTransfer();
			const content = typeof bytes === "string" ? bytes : Uint8Array.from(bytes as number[]);
			transfer.items.add(new File([content], fileName as string, { type: "image/png" }));
			box.dispatchEvent(new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }));
		},
		[name, data],
	);
}
export const mkd = (p: string) => mkdirSync(p, { recursive: true });
