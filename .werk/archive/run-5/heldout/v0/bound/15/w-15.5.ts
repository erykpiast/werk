import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { addProject, check, checkoutCopy, gitRepo, projects, serve, tmp, tokenOf } from "./w-lib.ts";

const base = tmp();
const alpha = gitRepo(join(base, "alpha"));
const userDir = join(base, "user");
const copy = checkoutCopy();
const listFile = join(userDir, "projects.json");
// The stored list holds only alpha.
const seed = await serve(alpha, userDir);
try {
	check((await addProject(seed.url, alpha)).ok, "seed alpha");
} finally {
	seed.stop();
}
await Bun.sleep(300);
const stored = readFileSync(listFile, "utf8");
check(JSON.parse(stored).length === 1, "stored list holds only alpha: " + stored);

const dev = await serve(copy, userDir, { WERK_DEV: "1" }, copy);
try {
	const list = await projects(dev.url);
	check(list[0]?.name === basename(copy) && list[0]?.dev === true, "checkout first with its plain name: " + JSON.stringify(list));
	check(list[1]?.name === "alpha", "alpha second: " + JSON.stringify(list));
	check(readFileSync(listFile, "utf8") === stored, "stored list changed: " + readFileSync(listFile, "utf8"));
	// The remove operation belongs to v0/25; the request names the project to remove.
	const r = await fetch(dev.url + "/projects", {
		method: "DELETE",
		headers: { "x-werk-token": await tokenOf(dev.url), "content-type": "application/json" },
		body: JSON.stringify({ name: list[0].name, path: list[0].path }),
	});
	check(r.status === 400 || r.status === 403 || r.status === 409 || r.status === 422, `removal of the checkout is refused with its own reason, got ${r.status}`);
	check((await projects(dev.url))[0]?.dev === true, "checkout stays first");
} finally {
	dev.stop();
}
await Bun.sleep(300);
const plain = await serve(alpha, userDir);
try {
	const list = await projects(plain.url);
	check(!list.some((e) => e.path === copy), "checkout is not on the list outside dev mode: " + JSON.stringify(list));
} finally {
	plain.stop();
}
