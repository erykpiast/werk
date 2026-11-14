import { readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { check, checkoutCopy, finish, getJson, repoDir, serve, tmp, tokenOf } from "./t1-lib.ts";

const home = tmp("werk-t1-home-");
const alpha = repoDir(tmp(), "alpha");
const file = join(home, "projects.json");
const stored = `${JSON.stringify([alpha], null, 2)}\n`;
writeFileSync(file, stored);
const copy = checkoutCopy();
const s = await serve(copy.dir, { WERK_USER_DIR: home, WERK_DEV: "1" }, copy.entry, copy.plugin);
let s2: Awaited<ReturnType<typeof serve>> | undefined;
try {
	const list = await getJson(`${s.url}/projects`);
	check(list[0]?.name === basename(copy.dir) && list[0]?.path === copy.dir, `the checkout is first with its plain folder name: ${JSON.stringify(list)}`);
	check(list[1]?.name === "alpha", `alpha is second: ${JSON.stringify(list)}`);
	check(readFileSync(file, "utf8") === stored, "the stored list file still holds only alpha");
	const token = tokenOf(await (await fetch(`${s.url}/`)).text());
	const name = encodeURIComponent(basename(copy.dir));
	const tried: string[] = [];
	let refused = false;
	for (const [method, path] of [["DELETE", `/projects/${name}`], ["DELETE", `/p/${name}`]] as const) {
		const r = await fetch(`${s.url}${path}`, { method, headers: { "x-werk-token": token } });
		tried.push(`${method} ${path} -> ${r.status}`);
		// 404 and 405 mean no such operation, not a refusal.
		if (r.status >= 400 && r.status !== 404 && r.status !== 405) refused = true;
	}
	check(refused, `the removal is refused by a remove operation (the server has none): ${tried.join(", ")}`);
	const after = await getJson(`${s.url}/projects`);
	check(after[0]?.path === copy.dir, "the checkout stays first on the list");
	await s.stop();
	s2 = await serve(alpha, { WERK_USER_DIR: home }, copy.entry, copy.plugin);
	const list2 = await getJson(`${s2.url}/projects`);
	check(!list2.some((e: { path: string }) => e.path === copy.dir), `the checkout is not on the list outside dev mode: ${JSON.stringify(list2)}`);
} finally {
	await s.stop();
	await s2?.stop();
}
finish();
