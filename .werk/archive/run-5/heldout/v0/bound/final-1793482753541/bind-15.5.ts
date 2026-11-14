import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { check, checkoutCopy, finish, getJson, repo, serve, serveEnv, tmp, tokenOf } from "./bind-lib.ts";
import { basename } from "node:path";

const base = tmp();
const home = tmp("werk-home-");
const alpha = repo(base, "alpha");
const file = join(home, "projects.json");
const stored = `${JSON.stringify([alpha], null, 2)}\n`;
writeFileSync(file, stored);
const copy = checkoutCopy();
// The copy has its own bunfig, so no extra preload is given.
const devEnv = { WERK_USER_DIR: home, WERK_DEV: "1" };
const s = await serve(copy.dir, devEnv, { entryFile: copy.entry });
try {
	const list = (await getJson(`${s.url}/projects`)).body as { name: string; path: string }[];
	check(list[0]?.name === basename(copy.dir), `the werk checkout is first with its plain folder name: ${JSON.stringify(list)}`);
	check(list[1]?.name === "alpha", `alpha is second: ${JSON.stringify(list)}`);
	check(readFileSync(file, "utf8") === stored, "the stored list file still holds only alpha");
	const token = tokenOf(await (await fetch(`${s.url}/`)).text());
	const name = encodeURIComponent(basename(copy.dir));
	let refused = 0;
	for (const [method, path] of [["DELETE", `/projects/${name}`], ["DELETE", `/p/${name}/`]] as const) {
		const r = await fetch(`${s.url}${path}`, { method, headers: { "x-werk-token": token } });
		if ([400, 403, 405, 409, 422].includes(r.status) && method === "DELETE" && r.status !== 405) refused++;
	}
	check(refused > 0, "removing the werk checkout is refused by a remove operation of the server (no remove route exists)");
	const after = (await getJson(`${s.url}/projects`)).body as { name: string }[];
	check(after[0]?.name === basename(copy.dir), "the werk checkout stays first on the list");
} finally {
	await s.stop();
}
// Start again outside dev mode, from another folder.
const s2 = await serve(alpha, serveEnv(home));
try {
	const list = (await getJson(`${s2.url}/projects`)).body as { name: string }[];
	check(!list.some((e) => e.name === basename(copy.dir)), `the werk checkout is not on the list outside dev mode: ${JSON.stringify(list)}`);
} finally {
	await s2.stop();
}
finish();
