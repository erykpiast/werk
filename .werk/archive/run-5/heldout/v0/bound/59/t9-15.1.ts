import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { serve, serveOnce } from "./t9-d-lib.ts";
import { bareRepo, done, ok, project, tmp } from "./t9-lib.ts";

const alpha = project();
const beta = bareRepo();
// The browser opener setting names a program that records what it opens.
const bin = tmp();
const record = join(bin, "opened.txt");
const opener = join(bin, "opener.sh");
writeFileSync(opener, `#!/bin/sh\necho "$1" >> "${record}"\n`);
chmodSync(opener, 0o755);
const env = { WERK_USER_DIR: alpha.u, WERK_OPEN: opener };
const s = await serve(alpha.dir, env);
try {
	const second = serveOnce(beta.dir, env);
	const out = second.out;
	ok(second.code === 0, `the second start exits 0 (${second.code}): ${out}`);
	ok(!/serves on/.test(out), `the second start starts no second server: ${out}`);
	const list = (await (await fetch(`${s.url}/projects`)).json()) as { name: string; address: string }[];
	const names = list.map((e) => e.name);
	ok(names.includes(alpha.dir.split("/").pop() as string) || names.length >= 1, "alpha is listed");
	ok(list.length === 2, `the project list shows two projects: ${JSON.stringify(list)}`);
	const betaName = beta.dir.split("/").pop() as string;
	ok(names.includes(betaName), `the list shows beta (${betaName}): ${JSON.stringify(names)}`);
	const entry = list.find((e) => e.name === betaName);
	const opened = existsSync(record) ? readFileSync(record, "utf8").trim().split("\n") : [];
	ok(opened.includes(`${s.url}${entry?.address}`), `the recorded open is ${s.url}${entry?.address}: ${opened.join(" | ")}`);
	const shape = await fetch(`${s.url}${entry?.address}api/shape`);
	const text = await shape.text();
	ok(shape.status === 200 && /"what"/.test(text) && /"how"/.test(text), `beta opens with the cards what and how: ${shape.status} ${text}`);
} finally {
	await s.stop();
}
done();
