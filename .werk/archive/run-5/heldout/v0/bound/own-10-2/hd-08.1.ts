import { check, finish, need, project } from "./hd-lib.ts";
import { fixCommands, splitArgs } from "./hd-lib-E.ts";
const p = project();
p.decided("root");
need(p.werk("add", "c", "--title", "We charge per seat", "--parent", "root").code === 0, "add c");
need(p.werk("accept", "c", "--actor", "you").code === 0, "accept c");
const r = p.werk("status", "c", "decided");
check(r.code === 1, `exit code 1, saw ${r.code}: ${r.all}`);
const facts = [...r.all.matchAll(/^\s+(\w+) MISSING/gm)].map((m) => m[1]);
check(JSON.stringify(facts) === JSON.stringify(["who", "option", "kill"]), `facts order who,option,kill; saw ${facts}`);
check(!/basis/i.test(r.all.replace(/c cannot be decided/, "")), "no basis fact listed");
const fixes = fixCommands(r.all);
check(fixes.length === 3, `three fix commands, saw ${fixes.length}`);
check(fixes.every((f) => /(^|\s)c(\s|:|$)/.test(f)), `each fix has the card id c: ${fixes.join(" | ")}`);
check(p.show("c").includes("[open]"), "card c still not decided");
// run the three printed fix commands, choosing a value where the print offers a choice
for (const f of fixes) {
	let cmd = f.replace(/\s+\(.*\)\s*$/, "").trim().replace(/^werk\s+/, "");
	cmd = cmd.replace("you|me|prototype", "you").replace("metric|manual|no-metric|revisit", "revisit");
	// a fix of the option fact prints two commands joined by "then"
	for (const part of cmd.split(/\s+then\s+/)) {
		const args = splitArgs(part).map((a) => (a === "..." ? "An option" : a));
		const x = p.werk(...args);
		check(x.code === 0, `printed fix "${part}" exits 0: ${x.all}`);
	}
}
const r2 = p.werk("status", "c", "decided");
check(r2.code === 0, `second status exits 0: ${r2.all}`);
check(/\[decided\]/.test(p.show("c")), `show c decided: ${p.show("c")}`);
finish();
