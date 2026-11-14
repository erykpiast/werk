import { done, ok, project, run, werk, type Proj } from "./lib-g4.ts";

function titled(p: Proj, id: string, title: string, extra: string[], decide: boolean) {
	run(p, ["add", id, "--title", title, ...extra, ...(decide ? ["--who", "me"] : [])]);
	run(p, ["accept", id, "--actor", "you"]);
	if (decide) {
		run(p, ["kill", id, "--form", "revisit"]);
		run(p, ["status", id, "decided"]);
	}
}
const p = project();
titled(p, "charge", "We charge per seat", ["--why", "The invoice lists each seat"], true);
titled(p, "numbers", "Invoice numbers are sequential", [], true);
titled(p, "limits", "Seat limits", ["--body", "The invoice may show the limit"], false);
// A removed card and a ghost that both hold the words seat and invoice.
titled(p, "gone", "Gone seat", ["--body", "seat invoice"], false);
run(p, ["remove", "gone", "--actor", "you"]);
run(p, ["add", "spook", "--title", "Seat ghost", "--body", "seat invoice"]);
const ids = (t: string) => t.split("\n").filter(Boolean).map((l) => l.trim().split(/\s+/)[0]);

const all = werk(p, ["search"]);
ok(all.code === 0, `search with no term exits 0: ${all.all}`);
const i = ids(all.out);
ok(i.includes("charge") && i.includes("numbers"), `one line for each decided card: ${all.out}`);
ok(/^charge\s+We charge per seat/m.test(all.out), `a line shows id and title: ${all.out}`);
ok(!i.includes("gone") && !i.includes("spook") && !i.includes("limits"), `removed, ghost and open cards are not listed: ${all.out}`);

const two = werk(p, ["search", "seat", "invoice"]);
ok(two.code === 0, `search seat invoice exits 0: ${two.all}`);
const j = ids(two.out);
ok(j.includes("limits") && j.includes("charge"), `both cards that hold both terms are listed, the open one too: ${two.out}`);
ok(!j.includes("numbers") && !j.includes("gone") && !j.includes("spook"), `one-term cards, the removed card and the ghost are not listed: ${two.out}`);
ok(/^limits\s+open\s+Seat limits/m.test(two.out) && /^charge\s+decided\s+We charge per seat/m.test(two.out), `each line shows id, status and title: ${two.out}`);
const under = werk(p, ["search", "SEAT", "--under", "numbers"]);
ok(!ids(under.out).includes("charge"), `charge is not listed under numbers: ${under.all}`);
done();
