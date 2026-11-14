import { check, finish, need, project } from "./zz-lib.ts";

const p = project();
const W = (...a: string[]) => p.werk(...a);
const ok = (r: { code: number; all: string }, m: string) => need(r.code === 0, `${m}: ${r.all}`);
// A card is decided only under a decided parent, so "product" is decided first.
p.decided("base");
p.decided("product");
p.decided("login", [], ["--parent", "product"]);
p.card("export", ["--parent", "product"]);
p.card("reports", ["--parent", "product"]);
ok(W("link", "reports", "base", "--type", "depends_on", "--why", "reports read base"), "link reports");
ok(W("reopen", "base", "--reason", "invalidated", "--why", "changed"), "reopen base");
ok(W("add", "ghost", "--title", "A proposed child", "--parent", "product"), "add the ghost");

const rollup = (l: string) => l.trim().startsWith("rollup:");
const lines = p.show("product").split("\n");
const head = lines.filter((l) => l.startsWith("rollup:"));
check(head.length === 1, `one rollup line for Product: ${lines.join("\n")}`);
const own = head[0] ?? "";
check(/\b4 cards\b/.test(own), `the line counts Product and its three children: ${own}`);
check(/\b2 open\b/.test(own) && /\b2 decided\b/.test(own) && /\b1 stale\b/.test(own), `open, decided and stale counts: ${own}`);
check(!/(^|[^0-9])0 \w/.test(own.replace("rollup:", "")), `no count of zero: ${own}`);
check(!/proto|postponed/.test(own), `no proto or postponed count: ${own}`);
check(!/5 cards/.test(own) && !/\b3 open\b/.test(own), `the ghost is in no count: ${own}`);
for (const c of ["login", "export", "reports"]) {
	const i = lines.findIndex((l) => new RegExp(`refines <- ${c}\\b`).test(l));
	check(i >= 0 && rollup(lines[i + 1] ?? ""), `a rollup line follows the refines row of ${c}: ${lines.join("\n")}`);
}
const g = lines.findIndex((l) => /refines <- ghost/.test(l));
check(g >= 0 && /held/.test(lines[g] ?? ""), `the ghost is listed as held: ${lines.join("\n")}`);
check(g >= 0 && !rollup(lines[g + 1] ?? ""), "the ghost row has no rollup line after it");

const login = p.show("login").split("\n");
const r = login.findIndex((l) => /refines -> product/.test(l));
check(r >= 0, `login has the refines row to product:\n${login.join("\n")}`);
check(r >= 0 && !rollup(login[r + 1] ?? ""), "no rollup line prints after the parent row");
check(!p.show("ghost").split("\n").some(rollup), "the ghost shows no rollup line");
finish();
