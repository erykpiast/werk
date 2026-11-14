import { chat, check, finish, lines, need, project, spoken } from "./hd-lib-F.ts";
const p = project();
need(p.werk("add", "billing", "--title", "Billing").code === 0, "add card");
chat(p, "pricing", [spoken("agent", "seats are the unit we bill")]);
const n = lines(p);
for (const bad of ["../pricing", "a/b", "a..b"]) {
	const r = p.werk("quote", "billing", bad, "seats");
	check(r.code !== 0 && /conversation name/.test(r.err), `from "${bad}" refused about the conversation name: ${r.code} ${r.all}`);
}
const both = p.werk("quote", "billing", "pricing", "seats", "--text", "seats");
check(both.code !== 0 && /refused/.test(both.err), "both last argument and --text refused: " + both.code + both.all);
check(lines(p) === n, `no new event after the refusals: ${n} -> ${lines(p)}`);
const ok = p.werk("quote", "billing", "pricing", "--text", "seats are the unit");
check(ok.code === 0 && ok.out.includes("billing:ex1"), "--text only gives billing:ex1: " + ok.all);
finish();
