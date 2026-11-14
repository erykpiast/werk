// Helpers of the held-out chat tests. Runs under Node (Playwright), so it starts Bun for the server.
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const HERE = dirname(fileURLToPath(import.meta.url));
const mk = (prefix: string) => realpathSync(mkdtempSync(join(tmpdir(), prefix)));

/** A copy of the base project, in a folder of its own. The base comes from the setup script when WERK_BASE is not set. */
export function copyBase(): string {
	let base = process.env.WERK_BASE ?? "";
	if (base === "" || !existsSync(join(base, ".git"))) {
		base = mk("hv-base-");
		execFileSync("sh", [join(HERE, "setup.sh")], { cwd: ROOT, env: { ...process.env, WERK_BASE: base } });
	}
	const dir = join(mk("hv-proj-"), "project");
	cpSync(base, dir, { recursive: true });
	return dir;
}

export const freePort = () =>
	new Promise<number>((res) => {
		const s = createServer();
		s.listen(0, "127.0.0.1", () => {
			const port = (s.address() as { port: number }).port;
			s.close(() => res(port));
		});
	});

export interface Rec {
	kind: "launch" | "message";
	number: number;
	role?: string;
	args?: string[];
	line?: string;
}

export interface Env {
	project: string;
	cfgPath: string;
	records(): Rec[];
	launches(): Rec[];
}

/** A project copy plus a stand-in agent named `claude` that is first on the program search list of the server. */
export function makeEnv(launches: Record<string, unknown>[] = []): Env & { bin: string; home: string } {
	const project = copyBase();
	const dir = mk("hv-agent-");
	const bin = join(dir, "bin");
	mkdirSync(bin);
	const wrapper = join(bin, "claude");
	writeFileSync(wrapper, `#!/bin/sh\nexec bun "${join(HERE, "hv-agent.ts")}" "$@"\n`);
	chmodSync(wrapper, 0o755);
	const cfgPath = join(dir, "cfg.json");
	writeFileSync(cfgPath, JSON.stringify({ launches }));
	const records = () =>
		existsSync(`${cfgPath}.rec.jsonl`)
			? readFileSync(`${cfgPath}.rec.jsonl`, "utf8")
					.split("\n")
					.filter(Boolean)
					.map((l) => JSON.parse(l) as Rec)
			: [];
	return { project, cfgPath, bin, home: mk("hv-home-"), records, launches: () => records().filter((r) => r.kind === "launch") };
}

export interface Server {
	url: string;
	proc: ChildProcess;
	output(): string;
	stop(): Promise<void>;
}

/** Starts this checkout's own `werk serve` in the project, in development mode (no built client exists), on a given port. */
export async function startServer(env: ReturnType<typeof makeEnv>, port: number, extra: string[] = []): Promise<Server> {
	const clean: Record<string, string> = {};
	for (const [k, v] of Object.entries(process.env)) {
		if (v !== undefined && !/^(WERK|CLAUDE|ANTHROPIC|GIT_)/i.test(k)) clean[k] = v;
	}
	const proc = spawn("bun", [join(ROOT, "server", "werk.ts"), "serve", "--port", String(port), ...extra], {
		cwd: env.project,
		env: {
			...clean,
			PATH: `${env.bin}:${clean.PATH ?? ""}`,
			HOME: env.home,
			WERK_DEV: "1",
			HV_AGENT_CFG: env.cfgPath,
		},
		stdio: ["ignore", "pipe", "pipe"],
	});
	let output = "";
	for (const s of [proc.stdout, proc.stderr])
		s?.on("data", (c) => {
			output += c;
		});
	const started = Date.now();
	for (;;) {
		if (new RegExp(`listening on http://127.0.0.1:${port}`).test(output)) break;
		if (proc.exitCode !== null) throw new Error(`the server exited: ${output}`);
		if (Date.now() - started > 90_000) {
			proc.kill("SIGKILL");
			throw new Error(`the server did not listen: ${output}`);
		}
		await new Promise((r) => setTimeout(r, 100));
	}
	const stop = async () => {
		if (proc.exitCode === null) {
			const exited = new Promise((r) => proc.once("exit", r));
			proc.kill("SIGTERM");
			await Promise.race([exited, new Promise((r) => setTimeout(r, 8000))]);
			if (proc.exitCode === null) proc.kill("SIGKILL");
		}
	};
	return { url: `http://127.0.0.1:${port}`, proc, output: () => output, stop };
}

export const chatLogLines = (project: string) => {
	const file = join(project, ".werk", "chat-logs", "chat.jsonl");
	return existsSync(file)
		? readFileSync(file, "utf8")
				.split("\n")
				.filter(Boolean)
				.map((l) => JSON.parse(l) as { speaker: string; kind: string; text: string; session: string })
		: [];
};
export const sessionFile = (project: string) => join(project, ".werk", "chat-logs", "chat.session");
export const storedSession = (project: string) =>
	existsSync(sessionFile(project)) ? readFileSync(sessionFile(project), "utf8").trim() : null;
