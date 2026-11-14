// 15.5: in dev mode the werk checkout is first, never stored and cannot be removed. Run: bun .werk-heldout/v5-15.5.ts
import { readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { appCopy, repo, serve, tmp, tokenOf } from "./v5-lib.ts";

const failures: string[] = [];
const check = (ok: unknown, msg: string) => {
	if (!ok) {
		failures.push(msg);
		console.error(`FAIL: ${msg}`);
	}
	return !!ok;
};

type Entry = { name: string; path: string; dev?: boolean };
const list = async (url: string) =>
	(await (await fetch(`${url}/projects`)).json()) as Entry[];

const app = appCopy(false);
const home = tmp("werk-v5h-");
const alpha = repo(tmp("werk-v5r-"), "alpha");
const file = join(home, "projects.json");
writeFileSync(file, `${JSON.stringify([alpha])}\n`);
const stored = readFileSync(file, "utf8");

const started: { stop(): void }[] = [];
try {
	// the person starts werk in dev mode from the werk checkout
	const dev = await serve(
		app.dir,
		{ WERK_USER_DIR: home, WERK_OPEN: "true", WERK_DEV: "1" },
		app.entry,
		app.plugin,
	);
	started.push(dev);
	const first = await list(dev.url);
	check(
		first.length === 2,
		`the project list holds two projects: ${JSON.stringify(first)}`,
	);
	check(
		first[0]?.path === app.dir && first[0]?.name === basename(app.dir),
		`the werk checkout is first with its plain folder name: ${JSON.stringify(first[0])}`,
	);
	check(
		first[1]?.path === alpha,
		`alpha is second: ${JSON.stringify(first[1])}`,
	);
	check(
		readFileSync(file, "utf8") === stored,
		"the stored project list file still holds only alpha",
	);

	// the person tries to remove the werk checkout from the list, with the page's token
	const token = tokenOf(await (await fetch(`${dev.url}/`)).text()) ?? "";
	const attempts: string[] = [];
	let refused = false;
	for (const [method, path, body] of [
		["DELETE", "/projects", { path: app.dir }],
		["DELETE", `/projects/${encodeURIComponent(basename(app.dir))}`, undefined],
		["POST", "/projects/remove", { path: app.dir }],
	] as const) {
		const r = await fetch(dev.url + path, {
			method,
			headers: { "x-werk-token": token, "content-type": "application/json" },
			body: body ? JSON.stringify(body) : undefined,
		});
		attempts.push(`${method} ${path} -> ${r.status}`);
		if (r.status >= 400 && r.status !== 404 && r.status !== 405) refused = true;
	}
	check(
		refused,
		`the removal is refused (no removal operation answers: ${attempts.join(", ")})`,
	);
	const after = await list(dev.url);
	check(
		after[0]?.path === app.dir,
		"the werk checkout stays first on the list",
	);
	check(
		readFileSync(file, "utf8") === stored,
		"the stored list file is unchanged after the removal try",
	);

	// the person stops werk and starts it again outside dev mode
	dev.stop();
	await Bun.sleep(300);
	const plain = await serve(
		alpha,
		{ WERK_USER_DIR: home, WERK_OPEN: "true" },
		app.entry,
		app.plugin,
	);
	started.push(plain);
	const second = await list(plain.url);
	check(
		!second.some((e) => e.path === app.dir),
		`the werk checkout is not on the project list outside dev mode: ${JSON.stringify(second)}`,
	);
} finally {
	for (const s of started) s.stop();
}
if (failures.length > 0) {
	console.error(`${failures.length} check(s) failed`);
	process.exit(1);
}
console.log("ok");
