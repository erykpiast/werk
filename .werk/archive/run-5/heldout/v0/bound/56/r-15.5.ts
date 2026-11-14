import { readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { done, ok, projectList, repoDir, serve, tmp } from "./r-lib.ts";
const u = tmp();
const alpha = repoDir();
const checkout = repoDir(); // stands for the werk checkout: its own source runs in dev mode
const file = join(u, "projects.json");
const stored = JSON.stringify([alpha]);
writeFileSync(file, stored);
let s = await serve(checkout, u, { WERK_DEV: "1" });
let list = await projectList(s.url);
ok(list[0]?.path === checkout && list[0]?.name === basename(checkout) && list[0]?.dev === true, "checkout first with its plain folder name: " + JSON.stringify(list));
ok(list[1]?.path === alpha, "alpha is second: " + JSON.stringify(list));
ok(readFileSync(file, "utf8") === stored, "stored list changed: " + readFileSync(file, "utf8"));
// Removal: a person removes a project from the list; the server must refuse it for the checkout.
const html = await (await fetch(s.url)).text();
const token = html.match(/<meta name="werk-token" content="([^"]+)"/)?.[1] ?? "";
const rm = await fetch(`${s.url}/projects/remove`, { method: "POST", headers: { "x-werk-token": token, "content-type": "application/json" }, body: JSON.stringify({ name: basename(checkout) }) });
ok(rm.status >= 400 && rm.status < 500 && rm.status !== 404 && rm.status !== 405, "removal of the checkout is refused by a removal operation: " + rm.status);
list = await projectList(s.url);
ok(list[0]?.path === checkout, "the checkout stays first");
await s.stop();
s = await serve(alpha, u);
list = await projectList(s.url);
ok(!list.some((p) => p.path === checkout), "outside dev mode the checkout is not listed: " + JSON.stringify(list.map((p) => p.path)));
await s.stop();
done();
