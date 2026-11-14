import { readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { check, checkoutCopy, finish, getJson, need, repo, serve, tmp } from "./bw-lib.ts";

type Entry = { name: string; path: string; dev?: boolean };
const base = tmp();
const home = tmp("bw-home-");
const alpha = repo(base, "alpha");
const co = checkoutCopy();
const listFile = join(home, "projects.json");
writeFileSync(listFile, `${JSON.stringify([alpha], null, 2)}\n`);
const stored = () => JSON.parse(readFileSync(listFile, "utf8")) as string[];
const names = async (url: string) => {
	const r = await getJson(`${url}/projects`);
	return Array.isArray(r.body) ? (r.body as Entry[]) : [];
};

// Dev mode, from the werk checkout.
const dev = await serve(co.dir, { WERK_USER_DIR: home, WERK_DEV: "1" }, co.entry);
try {
	const list = await names(dev.url);
	check(list[0]?.name === basename(co.dir), `the werk checkout is first with its plain folder name ${basename(co.dir)}: ${JSON.stringify(list)}`);
	check(list[1]?.name === "alpha", `alpha is second: ${JSON.stringify(list)}`);
	check(JSON.stringify(stored()) === JSON.stringify([alpha]), `the stored list still holds only alpha: ${JSON.stringify(stored())}`);
	// The person removes the werk checkout from the list.
	const first = list[0];
	need(first, "the list has a first entry");
	const tokenPage = await (await fetch(`${dev.url}/`)).text();
	const token = tokenPage.match(/<meta name="werk-token" content="([^"]*)"/)?.[1] ?? "";
	const attempts = [
		await fetch(`${dev.url}/projects/${encodeURIComponent(first?.name ?? "")}`, { method: "DELETE", headers: { "x-werk-token": token } }),
		await fetch(`${dev.url}/p/${encodeURIComponent(first?.name ?? "")}/`, { method: "DELETE", headers: { "x-werk-token": token } }),
	];
	const handled = attempts.some((r) => r.status === 400 || r.status === 403 || r.status === 409 || r.status === 422);
	check(handled, `the removal of the werk checkout is refused by a route of the server (no remove operation answers): ${attempts.map((r) => r.status).join(",")}`);
	check((await names(dev.url))[0]?.name === basename(co.dir), "the werk checkout stays first on the list");
} finally {
	await dev.stop();
}

// Outside dev mode.
const plain = await serve(alpha, { WERK_USER_DIR: home });
try {
	const list = await names(plain.url);
	check(!list.some((e) => e.path === co.dir), `the werk checkout is not on the list outside dev mode: ${JSON.stringify(list)}`);
} finally {
	await plain.stop();
}
finish();
