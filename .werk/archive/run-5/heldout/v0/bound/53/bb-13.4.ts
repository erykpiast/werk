import { check, finish, need, project, spoken } from "./bb-E-lib.ts";

const p = project();
need(p.run("add", "billing", "--title", "Billing", "--why", "w").code === 0, "add card");
p.chat("pricing", [spoken("seats are the unit we bill")]);
const before = p.map();

for (const name of ["../pricing", "a/b", "a..b"]) {
	const r = p.run("quote", "billing", name, "seats");
	check(r.code !== 0, `${name}: expected a refusal, exit ${r.code}`);
	check(/conversation name/.test(r.err), `${name}: the refusal is not about the conversation name: ${r.all}`);
}
check(p.map() === before, "the map log changed after the name refusals");

let r = p.run("quote", "billing", "pricing", "seats", "--text", "seats");
check(r.code !== 0 && /refused/.test(r.err), `words and --text together: ${r.all}`);
check(!/"quoted"/.test(p.map()), "a quoted event exists after the argument refusal");

r = p.run("quote", "billing", "pricing", "--text", "seats are the unit");
check(r.code === 0 && r.out.includes("billing:ex1"), `--text only: ${r.all}`);
finish();
