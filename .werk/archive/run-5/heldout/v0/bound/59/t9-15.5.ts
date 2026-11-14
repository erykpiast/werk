import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { appCopy, serve, tokenOf } from "./t9-d-lib.ts";
import { done, ok, tmp } from "./t9-lib.ts";

const app = appCopy(); // stands for the werk checkout
const u = tmp();
const alpha = join(tmp(), "alpha");
mkdirSync(alpha, { recursive: true });
Bun.spawnSync(["git", "init", "-q", alpha]);
const listFile = join(u, "projects.json");
const stored = `${JSON.stringify([alpha], null, 2)}\n`;
writeFileSync(listFile, stored);
const start = tmp(); // not a repository, so the start adds no folder
const opts = { entryPath: join(app, "src/cli/werk.ts"), pluginPath: join(app, "scripts/verbs-plugin.ts") };
const appName = app.split("/").pop() as string;
type Entry = { name: string; path: string; dev: boolean };
const dev = await serve(start, { WERK_USER_DIR: u, WERK_DEV: "1" }, opts);
try {
	const list = (await (await fetch(`${dev.url}/projects`)).json()) as Entry[];
	ok(list[0]?.path === app && list[0]?.name === appName && list[0]?.dev === true, `the werk checkout is first with its plain folder name: ${JSON.stringify(list)}`);
	ok(list[1]?.path === alpha && list[1]?.name === "alpha", `alpha is second: ${JSON.stringify(list)}`);
	ok(readFileSync(listFile, "utf8") === stored, "the stored list file still holds only alpha");
	const token = await tokenOf(dev.url);
	const rm = await fetch(`${dev.url}/projects`, {
		method: "DELETE",
		headers: { "x-werk-token": token, "content-type": "application/json" },
		body: JSON.stringify({ path: app, name: appName }),
	});
	const body = await rm.text();
	ok(rm.status >= 400 && rm.status < 500 && !/^not found$/.test(body.trim()), `the removal is refused with a reason (an operation to remove a project exists): ${rm.status} ${body}`);
	const after = (await (await fetch(`${dev.url}/projects`)).json()) as Entry[];
	ok(after[0]?.path === app, "the werk checkout stays first");
} finally {
	await dev.stop();
}
const plain = await serve(start, { WERK_USER_DIR: u }, opts);
try {
	const list = (await (await fetch(`${plain.url}/projects`)).json()) as Entry[];
	ok(!list.some((e) => e.path === app), `outside dev mode the werk checkout is not on the list: ${JSON.stringify(list)}`);
	ok(readFileSync(listFile, "utf8") === stored, "the stored list file still holds only alpha");
} finally {
	await plain.stop();
}
done();
