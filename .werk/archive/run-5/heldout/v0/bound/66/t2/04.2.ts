import { join } from "node:path";
import { check, cli, finish, project, read, realCard, run, verb } from "./lib-B.ts";

const d = cli();
const p = project();
const ran = join(p.dir, "ran.txt");
// Fixture verb "close": refuses to close a card that has an open child.
verb(
	d,
	"close.ts",
	`registerVerb({
	name: "close",
	summary: "Close a card",
	subverbs: ["card"],
	positionals: [{ name: "id", kind: "id" }],
	flags: { note: { kind: "text" } },
	run: (call) => {
		appendFileSync(${JSON.stringify(ran)}, "ran\\n");
		const map = readMap(call.map);
		const [id] = call.positionals;
		const open = [...map.nodes.values()].filter((n) => n.parent === id && n.status === "open");
		if (open.length > 0) {
			console.error("refused: " + id + " has an open child " + open[0].id + ": a card with an open child cannot be closed");
			return 1;
		}
		console.log(id + " is closed");
		return 0;
	},
});`,
);
realCard(p, "par");
realCard(p, "kid", ["--parent", "par"]);
realCard(p, "leaf");
const usage = /Usage: werk close <card> <id>/;
const before = p.map();

let r = run(d, p.dir, ["close", "card", "par", "--bogus"], p.home);
check(r.code === 2, `unknown flag exits 2, got ${r.code}: ${r.all}`);
check(usage.test(r.all), `unknown flag shows the usage line: ${r.all}`);
check(read(ran) === "" && p.map() === before, "unknown flag: verb did not run, map unchanged");

r = run(d, p.dir, ["close", "card"], p.home);
check(r.code === 2 && usage.test(r.all), `no id exits 2 with usage, got ${r.code}: ${r.all}`);
r = run(d, p.dir, ["close", "bogus", "par"], p.home);
check(r.code === 2 && usage.test(r.all), `unknown subverb exits 2 with usage, got ${r.code}: ${r.all}`);
check(read(ran) === "" && p.map() === before, "no run, map unchanged after unreadable calls");

r = run(d, p.dir, ["close", "card", "par"], p.home);
check(r.code === 1, `open child exits 1, got ${r.code}: ${r.all}`);
check(/open child/.test(r.all), `output states the rule: ${r.all}`);
check(p.map() === before, "map unchanged after refusal");
r = run(d, p.dir, ["close", "card", "leaf"], p.home);
check(r.code === 0, `no open child exits 0, got ${r.code}: ${r.all}`);
finish();
