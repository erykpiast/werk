import { readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { check, checkoutCopy, finish, gitRepo, serve, tmp, tokenOf } from "./fx-lib.ts";

type Entry = { name: string; path: string };
const list = async (url: string) => (await (await fetch(`${url}/projects`)).json()) as Entry[];

const home = tmp("werk-home-");
const alpha = gitRepo(tmp(), "alpha");
const file = join(home, "projects.json");
const stored = `${JSON.stringify([alpha], null, 2)}\n`;
writeFileSync(file, stored);
const co = checkoutCopy();
const name = basename(co.dir);

// Dev mode, started from the werk checkout.
const s = await serve(co.dir, { WERK_USER_DIR: home, WERK_DEV: "1" }, co.entry);
try {
	const l = await list(s.url);
	check(l[0]?.name === name, `the checkout is first with its plain folder name: ${JSON.stringify(l)}`);
	check(l[1]?.name === "alpha", `alpha is second: ${JSON.stringify(l)}`);
	check(readFileSync(file, "utf8") === stored, "the stored list file still holds only alpha");
	const token = tokenOf(await (await fetch(`${s.url}/`)).text());
	// There is no documented remove operation: try the natural ones, with the token.
	const tries: [string, string][] = [["DELETE", `/projects/${encodeURIComponent(name)}`], ["POST", `/projects/${encodeURIComponent(name)}/remove`]];
	const seen: string[] = [];
	let refused = false;
	for (const [method, path] of tries) {
		const r = await fetch(`${s.url}${path}`, { method, headers: { "x-werk-token": token, "content-type": "application/json" }, body: method === "POST" ? "{}" : undefined });
		seen.push(`${method} ${path} -> ${r.status} ${(await r.text()).slice(0, 80)}`);
		if ([400, 403, 409, 422].includes(r.status)) refused = true;
	}
	check(refused, `a remove of the checkout is refused by a remove operation: ${seen.join(" | ")}`);
	const after = await list(s.url);
	check(after[0]?.name === name, "the checkout stays first on the list");
} finally {
	await s.stop();
}

// Outside dev mode, from another folder.
const s2 = await serve(alpha, { WERK_USER_DIR: home }, co.entry);
try {
	const l = await list(s2.url);
	check(!l.some((e) => e.name === name), `the checkout is not on the list outside dev mode: ${JSON.stringify(l)}`);
} finally {
	await s2.stop();
}
finish();
