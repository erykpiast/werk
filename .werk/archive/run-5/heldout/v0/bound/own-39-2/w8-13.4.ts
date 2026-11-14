import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { check, finish, need, project } from "./w8-lib.ts";

const p = project();
p.card("billing");
const folder = join(p.dir, ".werk", "chats");
mkdirSync(folder, { recursive: true });
appendFileSync(
	join(folder, "pricing.jsonl"),
	`${JSON.stringify({ speaker: "person", time: "2026-01-01T00:00:00Z", session: "6ae61be7", kind: "spoken", text: "seats are the unit we bill" })}\n`,
);
const lines = () => readFileSync(p.mapLog, "utf8").split("\n").filter(Boolean).length;
const n = lines();

for (const name of ["../pricing", "a/b", ".hidden"]) {
	const r = p.werk("quote", "billing", name, "seats");
	check(r.code !== 0 && /conversation name/.test(r.err), `${name} is refused for its name: ${r.all}`);
}
const dots = p.werk("quote", "billing", "a..b", "seats");
check(dots.code !== 0 && /no exact match/.test(dots.err), `a..b is refused with no exact match: ${dots.all}`);
check(!/conversation name/.test(dots.all), `a..b gets no refusal about the name: ${dots.all}`);
check(lines() === n, "the map has no new excerpt after a..b");

const both = p.werk("quote", "billing", "pricing", "seats", "--text", "seats");
check(both.code !== 0 && lines() === n, `both forms are refused and nothing is written: ${both.all}`);

const ok = p.werk("quote", "billing", "pricing", "--text", "seats are the unit");
need(ok.code === 0, `the text option alone works: ${ok.all}`);
check(ok.out.includes("billing:ex1"), `the excerpt id billing:ex1 shows: ${ok.all}`);
finish();
