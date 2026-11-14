import { chat, done, nlines, ok, project, run, spoken, werk } from "./lib-g5.ts";
const p = project();
run(p, ["add", "billing", "--title", "Billing"]);
chat(p, "pricing", [spoken("seats are the unit we bill")]);
const n = nlines(p);
for (const name of ["../pricing", "a/b", "a..b"]) {
	const r = werk(p, ["quote", "billing", name, "seats"]);
	ok(r.code !== 0 && /conversation name/.test(r.all), `${name} refused for its name: ` + r.all);
}
const both = werk(p, ["quote", "billing", "pricing", "seats", "--text", "seats"]);
ok(both.code !== 0 && nlines(p) === n, "both forms refused, nothing written: " + both.all);
const good = werk(p, ["quote", "billing", "pricing", "--text", "seats are the unit"]);
ok(good.code === 0 && /billing:ex1/.test(good.out), "text option alone works: " + good.all);
done();
