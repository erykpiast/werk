import { check, finish, need, project, titled } from "./lib-D.ts";

const p = project();
const W = (...a: string[]) => p.werk(...a);
const ok = (r: { code: number; all: string }, m: string) => need(r.code === 0, `${m}: ${r.all}`);
titled(p, "charge", "We charge per seat", ["--why", "The invoice lists each seat"], true);
titled(p, "numbers", "Invoice numbers are sequential", [], true);
titled(p, "limits", "Seat limits", ["--body", "The invoice may show the limit"]);
// A removed card and a ghost that both hold the words seat and invoice.
titled(p, "gone", "Gone seat", ["--body", "seat invoice"]);
const rm = W("remove", "gone");
ok(rm, "remove");
const acc = W("accept", "gone", "--actor", "you");
ok(acc, "accept the removal");
ok(W("add", "spook", "--title", "Seat ghost", "--body", "seat invoice"), "add the ghost");
const ids = (t: string) => t.split("\n").filter(Boolean).map((l) => l.trim().split(/\s+/)[0]);

const all = W("search");
ok(all, "search with no term");
const i = ids(all.out);
check(i.includes("charge") && i.includes("numbers"), `one line for each decided card: ${all.out}`);
check(/^charge\s+We charge per seat/m.test(all.out), `a line shows id and title: ${all.out}`);
check(!i.includes("gone") && !i.includes("spook") && !i.includes("limits"), `the removed card, the ghost and the open card are not listed: ${all.out}`);

const two = W("search", "seat", "invoice");
ok(two, "search seat invoice");
const j = ids(two.out);
check(j.includes("limits") && j.includes("charge"), `both cards that hold both terms are listed: ${two.out}`);
check(!j.includes("numbers") && !j.includes("gone") && !j.includes("spook"), `the cards with one term, the removed card and the ghost are not listed: ${two.out}`);
check(/^limits\s+open\s+/m.test(two.out), `each line shows id, status and title: ${two.out}`);
const under = W("search", "SEAT", "--under", "numbers");
ok(under, "search under numbers");
check(!ids(under.out).includes("charge"), `charge is not listed under numbers: ${under.out}`);
finish();
