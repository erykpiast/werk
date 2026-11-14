import { done, ok, project, run, werk } from "./t9-lib.ts";
import { amend, decidedWith, shown } from "./t9c-lib.ts";
const p = project();
decidedWith(p, "a");
decidedWith(p, "d");
decidedWith(p, "b", [["a", "depends_on", "B reads A"]]);
decidedWith(p, "c", [["b", "depends_on", "C reads B"], ["d", "depends_on", "C reads D"]]);
amend(p, "b", "B now says more.");
const c = shown(p, "c");
ok(/mark: stale/.test(c) && /from #b, amended/.test(c) && c.includes("B now says more."), `c stale with amended trace: ${c}`);
const r = werk(p, ["rederive", "c", "--confirm", "b"]);
ok(r.code !== 0, `confirm with only b is refused, got ${r.code}`);
ok(/c -> d/.test(r.all) && r.all.includes("C reads D"), `refusal names link c to d with reason: ${r.all}`);
const m = r.all.match(/werk (rederive c --confirm \S+)/);
ok(!!m && /\bb\b/.test(m![1]!) && /\bd\b/.test(m![1]!), `refusal prints the full command: ${r.all}`);
if (m) {
	const printed = werk(p, m[1]!.split(/\s+/));
	ok(printed.code === 0, `printed command exits 0: ${printed.all}`);
}
ok(!/mark: stale/.test(shown(p, "c")), "c has no stale mark");
const st = werk(p, ["stale"]);
ok(/nothing/i.test(st.all) && !/stale c/.test(st.all), `stale says nothing is marked: ${st.all}`);
done();
