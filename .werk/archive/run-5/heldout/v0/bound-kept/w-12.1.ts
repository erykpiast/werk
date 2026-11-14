import { check, finish, need, project } from "./w-lib.ts";

const p = project();
const W = (...a: string[]) => p.werk(...a);
const ok = (r: { code: number; all: string }, m: string) => need(r.code === 0, `${m}: ${r.all}`);
// The decide check lets a card be decided only under a decided parent, so "product" is decided here.
p.decided("base");
p.decided("product");
p.decided("login", [], ["--parent", "product"]);
p.card("export", ["--parent", "product"]);
p.card("reports", ["--parent", "product"]);
ok(W("link", "reports", "base", "--type", "depends_on", "--why", "reports read base"), "link reports");
ok(W("reopen", "base", "--reason", "invalidated", "--why", "changed"), "reopen base");
ok(W("add", "ghost", "--title", "A proposed child", "--parent", "product"), "add the ghost");

const rollup = (text: string) => text.split("\n").filter((l) => l.startsWith("rollup:"));
const prod = p.show("product");
const own = rollup(prod)[0] ?? "";
check(rollup(prod).length >= 1 && /^rollup: 4 cards, 2 open, 2 decided; 1 stale$/.test(own), `show product has a rollup line for 4 cards with open, decided and stale counts: ${JSON.stringify(own)}\n${prod}`);
check(!/(^|[ ,;])0 \w+/.test(own.replace(/^rollup: /, "")), `the rollup line has no count of zero: ${own}`);
check(!/proto|postponed/.test(own), `the rollup line has no proto or postponed count: ${own}`);
const dec = p.show("login");
const rows = dec.split("\n");
const at = rows.findIndex((l) => /^\s*refines -> product/.test(l));
check(at >= 0, `show login has the refines row from product:\n${dec}`);
check(at >= 0 && rows.slice(at + 1).some((l) => l.trim() === own.trim()), `a rollup line for product prints after that row:\n${dec}`);
const g = p.show("ghost");
check(!/rollup/.test(g), `show of the ghost has no rollup line:\n${g}`);
finish();
