import { readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { check } from "./w-lib.ts";
import { checkoutCopy, entryOf, folder, machine, pluginOf, projectList, startServer } from "./w-lib15.ts";
const m = machine();
const alpha = folder("alpha");
const file = join(m.user, "projects.json");
writeFileSync(file, JSON.stringify([alpha]) + "\n");
const before = readFileSync(file, "utf8");
const checkout = checkoutCopy();
const dev = await startServer(checkout, m, { WERK_DEV: "1" }, entryOf(checkout), pluginOf(checkout));
let list = await projectList(dev.url);
check(list[0]?.path === checkout && list[0]?.name === basename(checkout), "checkout first with its plain folder name: " + JSON.stringify(list));
check(list[1]?.name === "alpha", "alpha second: " + JSON.stringify(list));
check(readFileSync(file, "utf8") === before, "the stored list changed");
// A removal of the werk checkout: no remove operation is reachable until the project switcher exists.
const tries = [
	() => fetch(`${dev.url}/projects/${encodeURIComponent(list[0]?.name as string)}`, { method: "DELETE" }),
	() => fetch(`${dev.url}/projects`, { method: "DELETE", body: JSON.stringify({ path: list[0]?.path }) }),
];
let refused = false;
for (const t of tries) {
	const r = await t();
	const text = await r.text();
	if (r.status === 403 && /token/.test(text)) {
		const retry = await fetch(r.url, { method: "DELETE", headers: { "x-werk-token": (await (await fetch(dev.url + "/")).text()).match(/content="([^"]+)"/)?.[1] ?? "" }, body: JSON.stringify({ path: list[0]?.path }) });
		const t2 = await retry.text();
		if (retry.status >= 400 && retry.status !== 404 && /dev|checkout|werk/i.test(t2)) refused = true;
		continue;
	}
	if (r.status >= 400 && r.status !== 404 && r.status !== 405 && /dev|checkout|werk/i.test(text)) refused = true;
}
check(refused, "no operation refuses the removal of the werk checkout (a 404 is not a refusal)");
list = await projectList(dev.url);
check(list[0]?.dev === true, "the checkout stays first");
dev.stop();
await Bun.sleep(300);
const plain = await startServer(alpha, m);
list = await projectList(plain.url);
check(!list.some((p) => p.path.includes(basename(checkout))), "the checkout is on the list outside dev mode: " + JSON.stringify(list));
plain.stop();
