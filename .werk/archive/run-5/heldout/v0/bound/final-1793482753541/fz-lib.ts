// Helpers of group H: two projects (alpha, beta) on one server, with stop and start of the server.
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname ?? __dirname, "..");
const entry = join(root, "src/cli/werk.ts");
const plugin = join(root, "scripts/verbs-plugin.ts");

function env(extra: Record<string, string>): Record<string, string> {
	const out: Record<string, string> = {};
	for (const [k, v] of Object.entries(process.env)) {
		if (v !== undefined && !k.startsWith("WERK_") && !k.startsWith("GIT_") && k !== "BUN_OPTIONS") out[k] = v;
	}
	return { ...out, ...extra };
}

export type Multi = {
	url: string;
	dirs: Record<string, string>;
	werk(project: string, ...args: string[]): { code: number; out: string };
	addCard(project: string, id: string, title: string, body?: string): void;
	stopServer(): void;
	startServer(): Promise<void>;
	cleanup(): void;
};

export async function multi(names: string[], firstCards: Record<string, [string, string][]> = {}): Promise<Multi> {
	const base = process.env.WERK_BASE;
	if (!base || !existsSync(join(base, ".git"))) throw new Error("WERK_BASE is not set to a base project");
	const parent = realpathSync(mkdtempSync(join(tmpdir(), "werk-hsH-")));
	const home = realpathSync(mkdtempSync(join(tmpdir(), "werk-homeH-")));
	const dirs: Record<string, string> = {};
	for (const n of names) {
		dirs[n] = join(parent, n);
		mkdirSync(dirs[n], { recursive: true });
		cpSync(base, dirs[n], { recursive: true });
	}
	const werk = (project: string, ...args: string[]) => {
		const r = spawnSync("bun", ["--preload", plugin, entry, ...args], { cwd: dirs[project], env: env({ WERK_USER_DIR: home }), encoding: "utf8" });
		return { code: r.status ?? -1, out: `${r.stdout}${r.stderr}` };
	};
	const addCard = (project: string, id: string, title: string, body?: string) => {
		const a = werk(project, "add", id, "--title", title, ...(body ? ["--body", body] : []));
		if (a.code !== 0) throw new Error(`add ${id}: ${a.out}`);
		const b = werk(project, "accept", id, "--actor", "you");
		if (b.code !== 0) throw new Error(`accept ${id}: ${b.out}`);
	};
	for (const [p, cards] of Object.entries(firstCards)) for (const [id, title] of cards) addCard(p, id, title);

	const procs: ChildProcess[] = [];
	let url = "";
	const killProc = (proc: ChildProcess) => {
		const kids = spawnSync("pgrep", ["-P", String(proc.pid)], { encoding: "utf8" }).stdout.split("\n").filter(Boolean);
		proc.kill("SIGTERM");
		for (const k of kids) {
			try {
				process.kill(Number(k), "SIGKILL");
			} catch {}
		}
	};
	const startIn = async (name: string): Promise<{ proc: ChildProcess; out: () => string }> => {
		const proc = spawn("bun", [entry, "serve", "--port", "0"], {
			cwd: dirs[name],
			env: env({ WERK_USER_DIR: home, BUN_OPTIONS: `--preload ${plugin}`, WERK_OPEN: "true" }),
			stdio: ["ignore", "pipe", "pipe"],
		});
		procs.push(proc);
		let out = "";
		proc.stdout?.on("data", (c) => {
			out += c;
		});
		proc.stderr?.on("data", (c) => {
			out += c;
		});
		return { proc, out: () => out };
	};
	const startServer = async () => {
		const first = await startIn(names[0] as string);
		let port = "";
		for (let i = 0; i < 600 && !port; i++) {
			port = first.out().match(/serves on http:\/\/127\.0\.0\.1:(\d+)/)?.[1] ?? "";
			if (!port) await new Promise((r) => setTimeout(r, 50));
		}
		if (!port) throw new Error(`werk serve did not start: ${first.out()}`);
		url = `http://127.0.0.1:${port}`;
		for (const n of names.slice(1)) {
			const other = await startIn(n);
			for (let i = 0; i < 200 && !/added/.test(other.out()); i++) await new Promise((r) => setTimeout(r, 50));
			if (!/added/.test(other.out())) throw new Error(`add ${n}: ${other.out()}`);
		}
	};
	await startServer();
	const m: Multi = {
		get url() {
			return url;
		},
		dirs,
		werk,
		addCard,
		stopServer() {
			for (const p of procs.splice(0)) killProc(p);
		},
		startServer,
		cleanup() {
			for (const p of procs.splice(0)) killProc(p);
		},
	} as Multi;
	return m;
}

export type CardOpts = { parent?: string; status?: "open" | "proto"; decided?: boolean; deps?: string[]; ghost?: boolean; forced?: boolean };

/** Adds a card as the person: proposed by `werk add`, then accepted. A decided card carries a kill criterion and depends on its deps. */
export function card(m: Multi, project: string, id: string, title: string, o: CardOpts = {}): void {
	const run = (...a: string[]) => {
		const r = m.werk(project, ...a);
		if (r.code !== 0) throw new Error(`werk ${a.join(" ")}: ${r.out}`);
	};
	run("add", id, "--title", title, ...(o.parent ? ["--parent", o.parent] : []), ...(o.status ? ["--status", o.status] : []), ...(o.decided ? ["--who", "me"] : []));
	if (o.ghost) return;
	run("accept", id, "--actor", "you");
	if (!o.decided) return;
	for (const d of o.deps ?? []) run("link", id, d, "--type", "depends_on", "--why", `${id} stands on ${d}`);
	if (o.forced) {
		// a decided card under an open parent: the decide check refuses it, so the move is written to the log
		appendFileSync(join(m.dirs[project] as string, ".werk", "log.jsonl"), `${JSON.stringify({ type: "statused", id, status: "decided" })}\n`);
		return;
	}
	run("kill", id, "--form", "revisit");
	run("status", id, "decided");
}
