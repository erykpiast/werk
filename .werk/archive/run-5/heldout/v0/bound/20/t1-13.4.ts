import { chat, check, finish, lineCount, need, project, realCard } from "./t1-lib.ts";
const p = project();
realCard(p, "billing", "Billing");
chat(p, "pricing", [{ speaker: "agent", text: "seats are the unit we bill" }]);
const n = lineCount(p);
for (const bad of ["../pricing", "a/b", ".hidden"]) {
	const r = p.werk("quote", "billing", bad, "seats");
	check(r.code !== 0 && /conversation name/i.test(r.err), `from "${bad}" refused about the conversation name: ${r.code} ${r.all}`);
}
const dots = p.werk("quote", "billing", "a..b", "seats");
check(dots.code !== 0 && /no exact match/i.test(dots.err), `a..b refused with no exact match: ${dots.all}`);
check(!/conversation name/i.test(dots.all), `a..b has no conversation-name refusal: ${dots.all}`);
check(lineCount(p) === n, `the map has no new excerpt: ${n} -> ${lineCount(p)}`);
const both = p.werk("quote", "billing", "pricing", "seats", "--text", "seats");
check(both.code !== 0 && /refused/.test(both.err), `both forms refused: ${both.all}`);
check(lineCount(p) === n, "no new excerpt after the both-forms refusal");
const ok = p.werk("quote", "billing", "pricing", "--text", "seats are the unit");
check(ok.code === 0 && ok.out.includes("billing:ex1"), `--text only gives billing:ex1: ${ok.all}`);
need(true, "");
finish();
