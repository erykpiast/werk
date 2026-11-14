import { check, finish, need, project } from "./bb-E-lib.ts";

const p = project();
const ok = (what: string, ...a: string[]) => {
	const r = p.run(...a);
	need(r.code === 0, `${what}: ${r.all}`);
};
// Product is decided first so that "Login" can be decided under it; Product is reopened later.
p.decided("Product");
p.card("Billing", ["--status", "proto"]); // moved under Product later
p.decided("Login", ["--parent", "Product"]);
p.decided("Core");
p.card("Export");
p.card("Reports");
p.decided("Archive");
// Export depends on Archive, so a postponed Archive pauses Export; Reports depends on Core, so an invalidated Core makes Reports stale.
ok("link Export", "link", "Export", "Archive", "--type", "depends_on", "--why", "needs the archive");
ok("link Reports", "link", "Reports", "Core", "--type", "depends_on", "--why", "needs core");
ok("postpone Archive", "reopen", "Archive", "--reason", "postponed", "--why", "later");
ok("invalidate Core", "reopen", "Core", "--reason", "invalidated", "--why", "changed");
p.decided("Search");
ok("reject Search", "reopen", "Search", "--reason", "rejected", "--why", "no");
ok("reopen Product", "reopen", "Product", "--reason", "invalidated", "--why", "rethink");
for (const c of ["Billing", "Export", "Reports", "Archive", "Search"]) ok(`move ${c}`, "move", c, "--parent", "Product");

const state = (id: string) => p.run("show", id).out;
check(/\[open\]/.test(state("Product")), "Product is not open");
check(/\[proto\]/.test(state("Billing")), "Billing is not proto");
check(/\[decided\]/.test(state("Login")), "Login is not decided");
check(/mark: paused/.test(state("Export")), `Export is not paused:\n${state("Export")}`);
check(/mark: stale/.test(state("Reports")), `Reports is not stale:\n${state("Reports")}`);
check(/mark: postponed/.test(state("Archive")), `Archive is not postponed:\n${state("Archive")}`);
check(/\[open\]/.test(state("Search")), "Search is not open after the reject");

let r = p.run("find", "Product");
check(r.code === 0, `find: ${r.all}`);
const rows = r.out.split("\n").filter(Boolean);
const ids = rows.map((l) => l.split(/\s+/)[0]);
check(JSON.stringify(ids) === JSON.stringify(["Product", "Billing", "Search"]), `find lists ${JSON.stringify(ids)}, want Product, Billing, Search\n${r.out}`);
check(rows[0] !== undefined && /^Product\s+open\s+Title of Product$/.test(rows[0]), `row 1: ${rows[0]}`);
check(rows[1] !== undefined && /^Billing\s+proto\s+Title of Billing$/.test(rows[1]), `row 2: ${rows[1]}`);
check(rows[2] !== undefined && /^Search\s+open\s+Title of Search$/.test(rows[2]), `row 3: ${rows[2]}`);
for (const n of ["Login", "Export", "Reports", "Archive"]) check(!ids.includes(n), `${n} is listed`);

r = p.run("find", "no-such-id");
check(r.code !== 0, "find of an unknown id exits 0");
check(/no-such-id/.test(r.all), `refusal does not name the id: ${r.all}`);
check(r.out.trim() === "", `a list is printed: ${r.out}`);

r = p.run("events");
check(r.code === 0, `events: ${r.all}`);
check(/"type":"reopened","id":"Search","reason":"rejected"/.test(r.out), `events lacks the reopen of Search:\n${r.out}`);
finish();
