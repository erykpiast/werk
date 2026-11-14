import { accept, add, check, finish, lines, need, ok, project } from "./hd-lib-D.ts";
const p = project();
p.card("pricing");
add(p, "bm", "--parent", "pricing");
add(p, "cps", "--parent", "bm");
add(p, "cpo", "--kind", "option");
ok(p, "link", "cpo", "cps", "--type", "alternative_to");
add(p, "ps", "--kind", "source", "--url", "http://example.com/survey", "--finding", "Seats beat orders.");
ok(p, "link", "cps", "ps", "--type", "supported_by");
add(p, "is", "--parent", "pricing");
ok(p, "link", "cps", "is", "--type", "depends_on", "--why", "The invoice must show the seat count.");
const pricingBefore = p.show("pricing").split("\n").filter((l) => !/rollup|refines/.test(l)).join("\n");
const pricingEvents = () => lines(p).map((l) => JSON.parse(l)).filter((e) => e.id === "pricing").length;
const evBefore = pricingEvents();
const r = p.werk("accept", "cps", "--actor", "you");
need(r.code === 0, `accept exits 0: ${r.code} ${r.all}`);
for (const id of ["bm", "cps", "cpo", "ps"]) {
	const s = p.show(id);
	check(!/ghost/.test(s) && !/\[held\]/.test(s.split("\n")[0] ?? ""), `${id} is real: ${s.split("\n")[0]}`);
}
const s = p.show("cps");
check(/supported_by -> ps\b(?! \[held\])/.test(s), `cps shows ps as its proof (supported_by, no held): ${s}`);
check(/\[proposed \(ghost/.test(p.show("is").split("\n")[0]), "is is still a ghost");
const pricingAfter = p.show("pricing").split("\n").filter((l) => !/rollup|refines/.test(l)).join("\n");
check(pricingAfter === pricingBefore && pricingEvents() === evBefore, `pricing unchanged: ${pricingBefore} VS ${pricingAfter}`);
finish();
