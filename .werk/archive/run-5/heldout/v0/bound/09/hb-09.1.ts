import { check, decided, finish, need, project } from "./hb-lib.ts";

const p = project();
const w = (...a: string[]) => p.werk(...a);
const today = new Date().toISOString().slice(0, 10);
decided(p, "a");
decided(p, "b", ["a"]);
decided(p, "c", ["b"]);
decided(p, "k", [], []);
need(w("link", "k", "b", "--type", "refines").code === 0, "k refines b");
const r = w("reopen", "a", "--why", "Charging moves to usage");
check(r.code === 0, `reopen a: ${r.err}${r.out}`);
const b = p.show("b");
check(/mark: stale/i.test(b), `B reads stale:\n${b}`);
check(
	/STALE from #a, invalidated/.test(b) &&
		b.includes(today) &&
		b.includes("Charging moves to usage") &&
		b.includes("b -> a: b takes a"),
	`trace on B:\n${b}`,
);
for (const id of ["c", "k"])
	check(!/mark:/i.test(p.show(id)), `${id} carries no mark:\n${p.show(id)}`);
need(w("add", "n", "--title", "N", "--who", "me").code === 0, "add n");
need(w("accept", "n", "--actor", "you").code === 0, "accept n");
need(
	w("link", "n", "a", "--type", "depends_on", "--why", "N takes A").code === 0,
	"n dep a",
);
const n = p.show("n");
check(!/stale|paused/i.test(n), `N carries no stale or paused mark:\n${n}`);
const st = w("stale").out;
check(/stale b\b/.test(st), `stale lists B as stale:\n${st}`);
check(
	/waiting n\b[\s\S]*waits on a/.test(st),
	`stale lists N waiting on A:\n${st}`,
);
need(w("kill", "n", "--form", "revisit").code === 0, "kill n");
const d = w("status", "n", "decided");
check(
	d.code !== 0 &&
		/waits? on[^\n]*\ba\b|waiting on[^\n]*\ba\b|basis[^\n]*\ba\b/i.test(
			d.err + d.out,
		),
	`deciding N fails and names A as the basis it waits on:\n${d.err}${d.out}`,
);
finish();
