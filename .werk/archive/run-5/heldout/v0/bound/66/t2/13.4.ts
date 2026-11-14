import { check, finish, project } from "./lib.ts";
import { all, chat, lines, spoken } from "./lib-E.ts";

const p = project();
p.werk("add", "billing", "--title", "Billing");
chat(p, "pricing", [spoken("seats are the unit we bill")]);
const n = lines(p);
for (const name of ["../pricing", "a/b", "a..b"]) {
	const r = p.werk("quote", "billing", name, "seats");
	check(r.code !== 0 && /conversation name/.test(r.err), `${name} is refused for its name: ${all(r)}`);
}
const both = p.werk("quote", "billing", "pricing", "seats", "--text", "seats");
check(both.code !== 0 && lines(p) === n, `both forms are refused and nothing is written: ${all(both)}`);
const ok = p.werk("quote", "billing", "pricing", "--text", "seats are the unit");
check(ok.code === 0 && /billing:ex1/.test(ok.out), `the text option alone works: ${all(ok)}`);
finish();
