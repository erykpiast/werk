import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { basename, join } from "node:path";
import { check, checkoutCopy, finish, repo, serve, serveEnv, tmp, tokenOf } from "./lib.ts";

type Entry = { name: string; path: string; dev?: boolean };
const home = tmp("werk-e155h-");
const alpha = repo(tmp("werk-e155-"), "alpha");
const co = checkoutCopy();
const listFile = join(home, "projects.json");
mkdirSync(home, { recursive: true });
writeFileSync(listFile, `${JSON.stringify([alpha], null, 2)}\n`);
const stored = () => JSON.parse(readFileSync(listFile, "utf8")) as string[];
const entries = async (url: string) => (await (await fetch(`${url}/projects`)).json()) as Entry[];
const plugin = { BUN_OPTIONS: `--preload ${co.dir}/scripts/verbs-plugin.ts` };

const dev = await serve(co.dir, serveEnv(home, { ...plugin, WERK_DEV: "1" }), { entryFile: co.entry });
try {
	const list = await entries(dev.url);
	check(list[0]?.name === basename(co.dir), `checkout first with plain name ${basename(co.dir)}: ${JSON.stringify(list)}`);
	check(list[1]?.name === "alpha", `alpha second: ${JSON.stringify(list)}`);
	check(JSON.stringify(stored()) === JSON.stringify([alpha]), `stored list holds only alpha: ${JSON.stringify(stored())}`);
	const token = tokenOf(await (await fetch(`${dev.url}/`)).text());
	const name = encodeURIComponent(list[0]?.name ?? "");
	const attempts = [
		await fetch(`${dev.url}/projects/${name}`, { method: "DELETE", headers: { "x-werk-token": token } }),
		await fetch(`${dev.url}/projects`, { method: "DELETE", headers: { "x-werk-token": token, "content-type": "application/json" }, body: JSON.stringify({ path: co.dir }) }),
		await fetch(`${dev.url}/p/${name}/`, { method: "DELETE", headers: { "x-werk-token": token } }),
	];
	check(attempts.some((r) => [400, 403, 409, 422].includes(r.status)), `removal refused by a rule (no remove operation answers a refusal): ${attempts.map((r) => r.status).join(",")}`);
	check((await entries(dev.url))[0]?.name === basename(co.dir), "checkout stays first");
} finally { await dev.stop(); }

const plain = await serve(alpha, serveEnv(home, plugin), { entryFile: co.entry });
try {
	const list = await entries(plain.url);
	check(!list.some((e) => e.path === co.dir), `checkout not on the list outside dev mode: ${JSON.stringify(list)}`);
} finally { await plain.stop(); }
finish();
