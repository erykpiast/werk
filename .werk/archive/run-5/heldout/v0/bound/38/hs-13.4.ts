import { check, finish, project } from "./hs-lib.ts";
import { chat, lines, spoken } from "./hs-lib13.ts";

const p = project();
p.werk("add", "billing", "--title", "Billing");
chat(p, "pricing", [spoken("seats are the unit we bill")]);
const n = lines(p);
for (const name of ["../pricing", "a/b", "a..b"]) {
	const r = p.werk("quote", "billing", name, "seats");
	check(r.code !== 0 && /conversation name/.test(r.err), `${name} is refused for its name: ${r.all}`);
}
const both = p.werk("quote", "billing", "pricing", "seats", "--text", "seats");
check(both.code !== 0 && lines(p) === n, `both forms are refused and nothing is written: ${both.all}`);
const ok = p.werk("quote", "billing", "pricing", "--text", "seats are the unit");
check(ok.code === 0 && /billing:ex1/.test(ok.out), `the text option alone works: ${ok.all}`);
finish();
