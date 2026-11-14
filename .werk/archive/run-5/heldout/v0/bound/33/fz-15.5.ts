// 15.5: a copy of this checkout runs in dev mode; its source folder is first, never stored, and cannot be removed.
import { cpSync, existsSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { check, finish, git, need, project, root, tmp } from "./zz-lib.ts";
import { killTree, projectList, startServe, tokenOf, waitListening } from "./zz-libG.ts";

// the "werk checkout": a copy of the sources (client included) with its own git repository
const dir = tmp("fz-app-");
for (const n of ["src", "client", "scripts", "package.json", "bunfig.toml", "tsconfig.json", "vite.config.ts", ".bun-version"]) {
	if (existsSync(join(root, n))) cpSync(join(root, n), join(dir, n), { recursive: true });
}
symlinkSync(join(root, "node_modules"), join(dir, "node_modules"));
git(dir, "init", "-q", "-b", "main");
const app = { dir, entry: join(dir, "src/cli/werk.ts"), plugin: join(dir, "scripts/verbs-plugin.ts") };

const alpha = project("alpha");
const file = join(alpha.home, "projects.json");
writeFileSync(file, JSON.stringify([alpha.dir]));
const stored = readFileSync(file, "utf8");
const env = { WERK_USER_DIR: alpha.home };
const dev = startServe(app, app.dir, { ...env, WERK_DEV: "1" });
let again: ReturnType<typeof startServe> | undefined;
try {
	await waitListening(dev);
	const list = await projectList(dev.url);
	check(list.length === 2, `two projects on the list: ${JSON.stringify(list)}`);
	check(list[0]?.path === app.dir && list[0]?.name === basename(app.dir), `the checkout is first with its plain folder name: ${JSON.stringify(list[0])}`);
	check(list[1]?.path === alpha.dir, `alpha is second: ${JSON.stringify(list[1])}`);
	check(readFileSync(file, "utf8") === stored, "the stored project list file changed");

	// the person tries to remove the checkout: every way the server offers to remove a project
	const token = tokenOf(await (await fetch(`${dev.url}/`)).text());
	const tries: string[] = [];
	let refused = false;
	for (const [method, path, body] of [
		["DELETE", "/projects", { path: app.dir }],
		["DELETE", `/projects/${encodeURIComponent(basename(app.dir))}`, undefined],
		["POST", "/projects/remove", { path: app.dir }],
	] as const) {
		const r = await fetch(dev.url + path, {
			method,
			headers: { "content-type": "application/json", ...(token ? { "x-werk-token": token } : {}) },
			body: body ? JSON.stringify(body) : undefined,
		});
		tries.push(`${method} ${path} -> ${r.status}`);
		// a refusal is an answer of the server that names the rule, not a missing route
		const text = await r.text();
		if (r.status >= 400 && r.status !== 404 && r.status !== 405 && /dev|checkout|werk/i.test(text)) refused = true;
	}
	check(refused, `no operation of the server refuses to remove the checkout (there is no remove operation): ${tries.join(" | ")}`);
	const after = await projectList(dev.url);
	check(after[0]?.path === app.dir, "the checkout stays first");

	killTree(dev.proc);
	again = startServe(app, alpha.dir, env);
	await waitListening(again, 30000);
	const list2 = await projectList(again.url);
	check(!list2.some((e) => e.path === app.dir), `the checkout is on the list outside dev mode: ${JSON.stringify(list2)}`);
	need(true, "");
} finally {
	killTree(dev.proc);
	killTree(again?.proc);
}
finish();
