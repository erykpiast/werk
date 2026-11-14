import { done, first, ghost, logLines, ok, project, real, run, show, werk } from "./lib-g3.ts";
const p = project();
real(p, "pricing");
ghost(p, "billing", "pricing");
ghost(p, "seat", "billing");
run(p, ["add", "order", "--kind", "option", "--title", "Charge per order", "--why_not", "slow"]);
run(p, ["link", "order", "seat", "--type", "alternative_to"]);
run(p, ["add", "survey", "--kind", "source", "--title", "Pricing survey", "--url", "https://example.com/s"]);
run(p, ["link", "seat", "survey", "--type", "supported_by"]);
ghost(p, "invoice", "what");
run(p, ["link", "seat", "invoice", "--type", "depends_on", "--why", "The invoice shows the seat count."]);
const head = (id: string) => show(p, id).out.split("\nlinks:")[0].replace(/^rollup:.*\n/m, "");
const pricingBefore = head("pricing");
const pricingEvents = () => logLines(p).filter((l) => JSON.parse(l).id === "pricing").length;
const evBefore = pricingEvents();
const r = werk(p, ["accept", "seat", "--actor", "you"]);
ok(r.code === 0, `accept succeeds: ${r.all}`);
for (const id of ["billing", "seat", "order", "survey"]) {
	const s = show(p, id);
	ok(s.code === 0 && !/ghost/.test(first(s.out)), `${id} is real: ${s.out}`);
}
ok(/supported_by -> survey/.test(show(p, "seat").out), `seat shows survey as proof: ${show(p, "seat").out}`);
ok(/ghost/.test(first(show(p, "invoice").out)), "invoice is still a ghost");
ok(head("pricing") === pricingBefore, `pricing changed: ${head("pricing")}`);
ok(pricingEvents() === evBefore, "a new event names pricing");
done();
