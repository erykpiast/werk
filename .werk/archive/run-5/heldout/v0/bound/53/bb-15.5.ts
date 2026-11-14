import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import {
	baseCopy,
	check,
	checkoutCopy,
	finish,
	getJson,
	serve,
	serveEnv,
	tmp,
	tokenOf,
} from "./bb-F-lib.ts";

const alpha = baseCopy("alpha");
const co = checkoutCopy();
const home = tmp("bbF-home-");
mkdirSync(home, { recursive: true });
const file = join(home, "projects.json");
const stored = `${JSON.stringify([alpha], null, 2)}\n`;
writeFileSync(file, stored);

const names = async (url: string) => {
	const l = await getJson(`${url}/projects`);
	return (Array.isArray(l.body) ? l.body : []) as {
		name: string;
		path: string;
		dev: boolean;
	}[];
};
const s = await serve(
	co.dir,
	serveEnv(home, {
		WERK_DEV: "1",
		BUN_OPTIONS: `--preload ${join(co.dir, "scripts/verbs-plugin.ts")}`,
	}),
	{ entryFile: co.entry },
);
try {
	const rows = await names(s.url);
	check(
		rows[0]?.path === co.dir && rows[0]?.name === basename(co.dir),
		`checkout first with plain folder name: ${JSON.stringify(rows)}`,
	);
	check(rows[1]?.name === "alpha", `alpha second: ${JSON.stringify(rows)}`);
	check(
		readFileSync(file, "utf8") === stored,
		"stored list file still holds only alpha",
	);
	// Try to remove the checkout. Control: the same operation must be able to remove the other project.
	const token = tokenOf(await (await fetch(`${s.url}/`)).text());
	const attempt = async (path: string) => {
		const tries: [string, string, object][] = [
			["DELETE", "/projects", { path }],
			["DELETE", `/p/${encodeURIComponent(basename(path))}/`, {}],
			["POST", "/projects/remove", { path }],
		];
		const out: string[] = [];
		for (const [method, url, body] of tries) {
			const r = await fetch(`${s.url}${url}`, {
				method,
				headers: { "x-werk-token": token, "content-type": "application/json" },
				body: JSON.stringify(body),
			});
			out.push(`${method} ${url} -> ${r.status}`);
		}
		return out;
	};
	const ctl = await attempt(alpha);
	const after = await names(s.url);
	check(
		!after.some((r) => r.name === "alpha"),
		`a removal operation exists (control: alpha removable); tried ${ctl.join(", ")}`,
	);
	const rm = await attempt(co.dir);
	const after2 = await names(s.url);
	check(
		after2[0]?.path === co.dir,
		`checkout stays first after removal attempt (${rm.join(", ")})`,
	);
} finally {
	await s.stop();
}
const s2 = await serve(alpha, serveEnv(home));
try {
	const rows = await names(s2.url);
	check(
		!rows.some((r) => r.path === co.dir),
		`outside dev mode the checkout is not listed: ${JSON.stringify(rows)}`,
	);
} finally {
	await s2.stop();
}
finish();
