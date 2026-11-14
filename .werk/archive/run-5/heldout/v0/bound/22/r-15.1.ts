import { basename } from "node:path";
import { done, ok, opener, projectList, repoDir, serve, startAgain, tmp, werk } from "./r-lib.ts";
const u = tmp();
const op = opener(u);
const alpha = repoDir();
const beta = repoDir();
const s = await serve(alpha, u, { WERK_OPEN: op.script });
const r = await startAgain(beta, u, { WERK_OPEN: op.script });
ok(r.code === 0, "the second start exits with code 0: " + r.code + " " + r.out);
ok(!/serves on/.test(r.out), "the second start started a second server: " + r.out);
const list = await projectList(s.url);
const names = list.map((p) => p.name);
ok(names.includes(basename(alpha)) && names.includes(basename(beta)), "project list shows alpha and beta: " + names.join(","));
const b = list.find((p) => p.name === basename(beta));
ok(!!b && op.opened() === `${s.url}${b.address}`, `recorded open is beta's address on the running port: ${op.opened()} vs ${s.url}${b?.address}`);
ok((await fetch(`${s.url}${b?.address}`)).status === 200, "beta page opens");
const bp = { dir: beta, u, log: `${beta}/.werk/log.jsonl` };
for (const id of ["what", "how"]) {
	const sh = werk(bp, ["show", id]);
	ok(sh.code === 0, `beta has an empty map with the card ${id}: ${sh.all.slice(0, 150)}`);
}
await s.stop();
done();
