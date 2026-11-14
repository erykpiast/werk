import { readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { appCopy, done, ok, tmp } from "./q-lib.ts";
import { cleanup, projectList, serve, token } from "./q-lib15.ts";
const u = tmp();
const alpha = appCopy();
const checkout = appCopy(); // the werk checkout: its source runs in dev mode
const file = join(u, "projects.json");
const stored = JSON.stringify([alpha.dir]);
writeFileSync(file, stored);
let s = await serve(checkout, u, { WERK_DEV: "1" });
let list = await projectList(s.url);
ok(list[0]?.path === checkout.dir && list[0]?.name === basename(checkout.dir) && list[0]?.dev === true, "the checkout is first with its plain folder name: " + JSON.stringify(list));
ok(list[1]?.path === alpha.dir, "alpha is second: " + JSON.stringify(list));
ok(readFileSync(file, "utf8") === stored, "the stored list changed: " + readFileSync(file, "utf8"));
// Removal is an operation of the project switcher (v0/25); a removal of a plain project must exist.
const tok = await token(s.url);
const del = (name: string) => fetch(`${s.url}/projects/${encodeURIComponent(name)}`, { method: "DELETE", headers: { "x-werk-token": tok } });
const rm = await del(basename(checkout.dir));
ok(rm.status >= 400 && rm.status < 500 && rm.status !== 404 && rm.status !== 405, "removing the checkout is refused by a removal operation: " + rm.status);
list = await projectList(s.url);
ok(list[0]?.path === checkout.dir, "the checkout stays first");
await s.stop();
s = await serve(alpha, u);
list = await projectList(s.url);
ok(!list.some((p) => p.path === checkout.dir), "outside dev mode the checkout is not on the list: " + JSON.stringify(list.map((p) => p.path)));
await s.stop();
cleanup();
done();
