import { basename } from "node:path";
import { appCopy, done, ok, tmp, werk } from "./q-lib.ts";
import { cleanup, opener, projectList, serve, startAgain } from "./q-lib15.ts";
const u = tmp();
const op = opener(u);
const alpha = appCopy();
const beta = appCopy(); // a second git repository with no map
const s = await serve(alpha, u, { WERK_OPEN: op.script });
const r = await startAgain(beta, u, { WERK_OPEN: op.script });
ok(r.code === 0, "the second start exits (code 0) and does not stay: " + r.code + " " + r.out);
ok(!/serves on/.test(r.out), "the second start started a second server: " + r.out);
const list = await projectList(s.url);
const names = list.map((p) => p.name);
ok(names.includes(basename(alpha.dir)) && names.includes(basename(beta.dir)), "the project list shows alpha and beta: " + names.join(","));
const b = list.find((p) => p.name === basename(beta.dir));
const opened = op.opened();
ok(!!b && opened === `${s.url}${b.address}`, `the recorded browser open is the address of beta on the running port: ${opened} vs ${s.url}${b?.address}`);
const page = await fetch(`${s.url}${b?.address}`);
ok(page.status === 200, "beta opens: " + page.status);
const bp = { dir: beta.dir, u, log: `${beta.dir}/.werk/log.jsonl` };
for (const id of ["what", "how"]) {
	const sh = werk(bp, ["show", id], {});
	ok(sh.code === 0, `beta opens with an empty map that has the card ${id}: ${sh.all.slice(0, 200)}`);
}
await s.stop();
cleanup();
done();
