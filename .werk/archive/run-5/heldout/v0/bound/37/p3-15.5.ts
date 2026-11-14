import { type ChildProcess, spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import {
	check,
	checkoutCopy,
	cleanEnv,
	copyBase,
	finish,
	need,
} from "./p3-lib.ts";

type Entry = { name: string; path: string; dev?: boolean };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function start(entry: string, cwd: string, env: Record<string, string>) {
	const proc: ChildProcess = spawn("bun", [entry, "serve", "--port", "0"], {
		cwd,
		env: cleanEnv({ WERK_OPEN: "true", ...env }),
		stdio: ["ignore", "pipe", "pipe"],
	});
	let out = "";
	proc.stdout?.on("data", (c) => {
		out += c;
	});
	proc.stderr?.on("data", (c) => {
		out += c;
	});
	const t0 = Date.now();
	while (Date.now() - t0 < 60_000) {
		const m = out.match(/serves on http:\/\/127\.0\.0\.1:(\d+)/);
		if (m) return { proc, url: `http://127.0.0.1:${m[1]}`, out: () => out };
		if (proc.exitCode !== null) break;
		await sleep(50);
	}
	proc.kill("SIGKILL");
	throw new Error(`werk serve did not start: ${out}`);
}
async function stop(proc: ChildProcess) {
	if (proc.exitCode !== null) return;
	const ended = new Promise((r) => proc.once("exit", r));
	proc.kill("SIGTERM");
	await Promise.race([ended, sleep(5000)]);
	proc.kill("SIGKILL");
}
const projects = async (url: string): Promise<Entry[]> => {
	const r = await fetch(`${url}/projects`);
	const body = (await r.json()) as unknown;
	return Array.isArray(body) ? (body as Entry[]) : [];
};

// The stored list holds only "alpha": a copy of the base project, in a folder of that name.
const alpha = copyBase("alpha");
const listFile = join(alpha.home, "projects.json");
writeFileSync(listFile, `${JSON.stringify([alpha.dir], null, 2)}\n`);
const stored = readFileSync(listFile, "utf8");
const co = checkoutCopy();

const dev = await start(co.entry, co.dir, {
	WERK_USER_DIR: alpha.home,
	WERK_DEV: "1",
});
try {
	const list = await projects(dev.url);
	check(
		list[0]?.path === co.dir && list[0]?.name === basename(co.dir),
		`the werk checkout is first with its plain folder name ${basename(co.dir)}: ${JSON.stringify(list)}`,
	);
	check(
		list[1]?.name === "alpha" && list[1]?.path === alpha.dir,
		`alpha is second: ${JSON.stringify(list)}`,
	);
	check(
		list.length === 2,
		`the list holds two projects: ${JSON.stringify(list)}`,
	);
	check(
		readFileSync(listFile, "utf8") === stored,
		`the stored list file still holds only alpha: ${readFileSync(listFile, "utf8")}`,
	);

	// The person tries to remove the werk checkout: a changing request with the page's token.
	const page = await (
		await fetch(`${dev.url}/p/${encodeURIComponent(list[0]?.name ?? "")}/map`)
	).text();
	const token =
		page.match(/<meta name="werk-token" content="([^"]*)"/)?.[1] ?? "";
	need(token !== "", "the page carries a token");
	const headers = { "x-werk-token": token, "content-type": "application/json" };
	const name = encodeURIComponent(list[0]?.name ?? "");
	const attempts: string[] = [];
	let refused = false;
	for (const [method, path, body] of [
		["DELETE", `/projects/${name}`, undefined],
		["DELETE", "/projects", JSON.stringify({ path: co.dir })],
		["POST", "/projects/remove", JSON.stringify({ path: co.dir })],
	] as const) {
		const r = await fetch(dev.url + path, {
			method,
			headers,
			...(body ? { body } : {}),
		});
		attempts.push(`${method} ${path} -> ${r.status}`);
		// A refusal is an answer of the removal operation itself, not "no such route".
		if (
			r.status >= 400 &&
			r.status < 500 &&
			r.status !== 404 &&
			r.status !== 405
		)
			refused = true;
	}
	check(
		refused,
		`the removal of the werk checkout is refused (no remove operation answers): ${attempts.join(", ")}`,
	);
	const after = await projects(dev.url);
	check(
		after[0]?.path === co.dir,
		`the werk checkout stays first on the list: ${JSON.stringify(after)}`,
	);
	check(
		readFileSync(listFile, "utf8") === stored,
		"the stored list file is unchanged after the removal attempt",
	);
} finally {
	await stop(dev.proc);
}

// Outside dev mode.
const plain = await start(co.entry, alpha.dir, { WERK_USER_DIR: alpha.home });
try {
	const list = await projects(plain.url);
	check(
		!list.some((e) => e.path === co.dir || e.dev),
		`the werk checkout is not on the project list outside dev mode: ${JSON.stringify(list)}`,
	);
} finally {
	await stop(plain.proc);
}
finish();
