import { check, finish, need, project } from "./w-lib.ts";

const p = project();
const W = (...a: string[]) => p.werk(...a);
const ok = (r: { code: number; all: string }, m: string) => need(r.code === 0, `${m}: ${r.all}`);
// A decided card needs a decided parent, so the cards that are decided now sit under decided cards first.
p.decided("base");
p.decided("product");
p.decided("login", [], ["--parent", "product"]);
p.decided("holder");
p.card("billing", ["--parent", "holder", "--status", "proto"]);
p.decided("archive", [], ["--parent", "holder"]);
p.decided("search", [], ["--parent", "holder"]);
// product opens again: only login is below it now and turns stale.
ok(W("reopen", "product", "--reason", "invalidated", "--why", "again"), "reopen product");
p.card("export", ["--parent", "product"]);
p.card("reports", ["--parent", "product"]);
ok(W("link", "export", "archive", "--type", "depends_on", "--why", "export reads the archive"), "link export");
ok(W("link", "reports", "base", "--type", "depends_on", "--why", "reports read base"), "link reports");
ok(W("reopen", "archive", "--reason", "postponed", "--why", "later"), "postpone archive");
ok(W("reopen", "search", "--reason", "rejected", "--why", "no"), "reopen search as rejected");
ok(W("move", "billing", "--parent", "product"), "move billing");
ok(W("move", "archive", "--parent", "product"), "move archive");
ok(W("move", "search", "--parent", "product"), "move search");
ok(W("reopen", "base", "--reason", "invalidated", "--why", "changed"), "reopen base");

const stale = p.show("reports");
check(/stale/i.test(stale), `reports is stale:\n${stale}`);
const f = W("find", "product");
ok(f, "find product");
const lines = f.out.split("\n").filter(Boolean);
const ids = lines.map((l) => l.trim().split(/\s+/)[0]);
check(ids.join(",") === "product,billing,search", `find lists product, then billing, then search: ${f.out}`);
check(lines.every((l) => /^\S+\s+(open|proto|decided)\s+\S/.test(l)), `each line shows id, status and title: ${f.out}`);
const bad = W("find", "no-such-card");
check(bad.code !== 0 && /no-such-card/.test(bad.err) && bad.out.trim() === "", `a refusal names the unknown id and lists no cards: ${bad.all}`);
const ev = W("events");
ok(ev, "events");
check(/"type":"reopened","id":"search"/.test(ev.out), `events shows the reopen of search: ${ev.out}`);
finish();
