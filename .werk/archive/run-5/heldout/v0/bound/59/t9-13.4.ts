import { card, chat, show, spoken } from "./t9-d-lib.ts";
import { done, ok, project, werk } from "./t9-lib.ts";

const p = project();
card(p, "billing");
chat(p, "pricing", [spoken("seats are the unit we bill")]);
const before = await Bun.file(p.log).text();
for (const name of ["../pricing", "a/b", "a..b"]) {
	const r = werk(p, ["quote", "billing", name, "seats"]);
	ok(r.code !== 0 && /conversation name/.test(r.all), `${name} is refused for its name: ${r.all}`);
}
const both = werk(p, ["quote", "billing", "pricing", "seats", "--text", "seats"]);
ok(both.code !== 0, `words both ways are refused: ${both.all}`);
ok((await Bun.file(p.log).text()) === before, "the map has no new excerpt");
const one = werk(p, ["quote", "billing", "pricing", "--text", "seats are the unit"]);
ok(one.code === 0 && one.out.includes("billing:ex1"), `the text option gives billing:ex1: ${one.all}`);
ok(show(p, "billing").includes("billing:ex1"), "card shows the excerpt");
done();
