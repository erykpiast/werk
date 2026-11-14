import { check, finish, me, need, project, titled } from "./hd-lib-F.ts";
const p = project();
const ok = (r: { code: number; all: string }, m: string) => need(r.code === 0, `${m}: ${r.all}`);
const acc = (id: string) => ok(me(p, "accept", id), "accept " + id);
// Product decided first, so that Login can be decided under it; then Product is reopened (open, no mark of its own).
titled(p, "Product", "Product", [], true);
titled(p, "Login", "Login", ["--parent", "Product"], true);
ok(me(p, "reopen", "Product", "--reason", "invalidated", "--why", "rethink"), "reopen Product");
// helper cards outside Product
titled(p, "Z", "Z base", [], true);
titled(p, "W", "W base", [], true);
// Billing: proto
ok(p.werk("add", "Billing", "--title", "Billing", "--parent", "Product", "--status", "proto"), "add Billing"); acc("Billing");
// Export: open and paused (depends on Z which is postponed)
titled(p, "Export", "Export", ["--parent", "Product"]);
ok(p.werk("link", "Export", "Z", "--type", "depends_on", "--why", "needs Z"), "link Export Z");
ok(me(p, "reopen", "Z", "--reason", "postponed", "--why", "later"), "postpone Z");
// Reports: open and stale
titled(p, "Reports", "Reports", ["--parent", "Product"]);
ok(p.werk("link", "Reports", "W", "--type", "depends_on", "--why", "needs W"), "link Reports W");
ok(me(p, "reopen", "W", "--reason", "invalidated", "--why", "changed"), "reopen W");
// Archive: decided, postponed, then moved under Product
titled(p, "Archive", "Archive", [], true);
ok(me(p, "reopen", "Archive", "--reason", "postponed", "--why", "later"), "postpone Archive");
ok(p.werk("move", "Archive", "--parent", "Product"), "move Archive");
// Search: decided, reopened rejected, moved under Product
titled(p, "Search", "Search", [], true);
ok(me(p, "reopen", "Search", "--reason", "rejected", "--why", "no"), "reopen Search");
ok(p.werk("move", "Search", "--parent", "Product"), "move Search");
const st = (id: string) => p.show(id);
need(/\[open\]/.test(st("Product")) && !/mark:/.test(st("Product")), "Given Product open, no mark: " + st("Product"));
need(/parent: Product/.test(st("Billing")) && /\[proto\]/.test(st("Billing")), "Given Billing proto: " + st("Billing"));
need(/\[decided\]/.test(st("Login")), "Given Login decided");
need(/mark: paused/.test(st("Export")), "Given Export paused: " + st("Export"));
need(/mark: stale/.test(st("Reports")), "Given Reports stale: " + st("Reports"));
need(/mark: postponed/.test(st("Archive")) && /parent: Product/.test(st("Archive")), "Given Archive postponed: " + st("Archive"));
need(/\[open\]/.test(st("Search")) && /parent: Product/.test(st("Search")), "Given Search open under Product: " + st("Search"));

const f = p.werk("find", "Product");
need(f.code === 0, "find Product: " + f.all);
const rows = f.out.split("\n").filter(Boolean);
check(rows.map((r) => r.split(/\s+/)[0]).join(",") === "Product,Billing,Search", "Product, Billing, Search in that order: " + f.out);
check(/^Product {2}open {2}Product$/.test(rows[0] ?? "") && /^Billing {2}proto {2}Billing$/.test(rows[1] ?? "") && /^Search {2}open {2}Search$/.test(rows[2] ?? ""), "lines show id, status, title: " + f.out);
check(!/Login|Export|Reports|Archive/.test(f.out), "Login, Export, Reports, Archive not listed: " + f.out);
const bad = p.werk("find", "nosuchcard");
check(bad.code !== 0 && /nosuchcard/.test(bad.all), "refusal names the unknown id: " + bad.code + bad.all);
check(bad.out.trim() === "", "no list of cards: " + bad.out);
const ev = p.werk("events");
check(ev.code === 0 && /reopened/.test(ev.out.split("\n").filter((l) => /"Search"/.test(l)).join("\n")), "events include the reopen of Search: " + ev.out);
finish();
