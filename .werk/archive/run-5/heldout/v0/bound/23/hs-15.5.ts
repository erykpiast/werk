import { readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { check, finish, getJson, project, root, serve, serveEnv, tmp } from "./hs-lib.ts";

// The stored project list holds only the folder alpha.
const alpha = project("alpha");
const file = join(alpha.home, "projects.json");
const stored = `${JSON.stringify([alpha.dir], null, 2)}\n`;
writeFileSync(file, stored);
const checkout = basename(root);

// Dev mode, started from the werk checkout.
const s = await serve(root, { WERK_USER_DIR: alpha.home, WERK_DEV: "1", BUN_OPTIONS: serveEnv(alpha.home).BUN_OPTIONS as string });
try {
	const list = (await getJson(`${s.url}/projects`)) as { name: string }[];
	check(list[0]?.name === checkout, `the werk checkout is first with its plain folder name ${checkout}: ${JSON.stringify(list)}`);
	check(list[1]?.name === "alpha", `alpha is second: ${JSON.stringify(list)}`);
	check(readFileSync(file, "utf8") === stored, "the stored project list file still holds only alpha");
	const token = ((await (await fetch(`${s.url}/`)).text()).match(/<meta name="werk-token" content="([^"]*)"/) ?? [])[1] ?? "";
	// Remove the werk checkout from the list: the server has no remove operation yet, so the attempt is a DELETE of the project.
	const r = await fetch(`${s.url}/projects/${encodeURIComponent(checkout)}`, { method: "DELETE", headers: { "x-werk-token": token } });
	check([400, 403, 409, 422].includes(r.status), `the removal of the werk checkout is refused by a remove operation (status ${r.status})`);
	const after = (await getJson(`${s.url}/projects`)) as { name: string }[];
	check(after[0]?.name === checkout, "the werk checkout stays first on the list");
} finally {
	await s.stop();
}
// Start again outside dev mode.
const s2 = await serve(alpha.dir, serveEnv(alpha.home));
try {
	const list = (await getJson(`${s2.url}/projects`)) as { name: string }[];
	check(!list.some((e) => e.name === checkout), `the werk checkout is not on the project list outside dev mode: ${JSON.stringify(list)}`);
} finally {
	await s2.stop();
}
finish();
