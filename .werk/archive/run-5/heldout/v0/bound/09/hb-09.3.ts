import { amend, check, decided, finish, need, project } from "./hb-lib.ts";
const p = project();
const w = (...a: string[]) => p.werk(...a);
decided(p, "a");
decided(p, "d");
decided(p, "b", ["a"]);
decided(p, "c", ["b", "d"]);
const sentence = "Charging happens per seat each month.";
const miss = amend(p, "b", sentence);
need(miss === "", `B can be amended and the amend accepted: ${miss}`);
const c1 = p.show("c");
check(/mark: stale/i.test(c1) && /STALE from #b, amended/.test(c1) && c1.includes(sentence), `C reads stale with the amended trace:\n${c1}`);
const r = w("rederive", "c", "--confirm", "b");
const text = r.err + r.out;
check(r.code !== 0, `rederive C --confirm B is refused: ${text}`);
check(/c -> d|link from c to d|c to d/i.test(text) && text.includes("c takes d"), `the refusal names the link from C to D with its reason:\n${text}`);
const printed = text.split("\n").map((l) => l.trim()).find((l) => /rederive c --confirm/.test(l) && /\bb\b/.test(l) && /\bd\b/.test(l));
check(!!printed, `the refusal prints the full command that lists B and D:\n${text}`);
if (printed) {
	const args = printed.replace(/^.*?rederive/, "rederive").split(/\s+/).map((s) => s.replace(/^["']|["']$/g, ""));
	const run = w(...args);
	check(run.code === 0, `the printed command works: ${run.err}${run.out}`);
}
check(!/mark:/i.test(p.show("c")), `C has no stale mark:\n${p.show("c")}`);
check(/nothing is marked/.test(w("stale").out), `stale says nothing is marked:\n${w("stale").out}`);
finish();
