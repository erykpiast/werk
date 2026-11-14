import { check, finish, need, project, realCard } from "./bind-lib.ts";
const p = project();
realCard(p, "pricing", ["--parent", "what"]);
const add = (args: string[]) => need(p.werk("add", ...args).code === 0, `add ${args.join(" ")}`);
add(["billing-model", "--title", "Billing model", "--parent", "pricing"]);
add(["charge-per-seat", "--title", "Charge per seat", "--parent", "billing-model"]);
add(["charge-per-order", "--kind", "option", "--title", "Charge per order"]);
add(["pricing-survey", "--kind", "source", "--title", "Pricing survey"]);
add(["invoice-shows-seats", "--title", "Invoice shows seats", "--parent", "pricing"]);
const link = (a: string, b: string, t: string, why?: string) =>
	need(p.werk("link", a, b, "--type", t, ...(why ? ["--why", why] : [])).code === 0, `link ${a} ${t} ${b}`);
link("charge-per-order", "charge-per-seat", "alternative_to");
link("charge-per-seat", "pricing-survey", "supported_by");
link("charge-per-seat", "invoice-shows-seats", "depends_on", "Seats come from the invoice.");
const headOf = (id: string) => p.show(id).split("\nlinks:")[0];
const pricingBefore = headOf("pricing");

const r = p.werk("accept", "charge-per-seat", "--actor", "you");
check(r.code === 0, `accept succeeds: ${r.err}`);
const isReal = (id: string) => /\[(open|proto|decided)\]/.test(p.show(id).split("\n")[0] ?? "");
for (const id of ["billing-model", "charge-per-seat", "charge-per-order", "pricing-survey"]) check(isReal(id), `${id} is real`);
const seat = p.show("charge-per-seat");
check(/supported_by -> pricing-survey(?! \[held\])/.test(seat), `charge-per-seat shows pricing-survey as proof:\n${seat}`);
check(!isReal("invoice-shows-seats") && /proposed \(ghost/.test(p.show("invoice-shows-seats")), "invoice-shows-seats is still a ghost");
check(headOf("pricing") === pricingBefore, "pricing is unchanged");
finish();
