import { check, cli, log, project, verb, werk } from "./lib04.ts";
const d = cli();
// The map is lines of {"id","parent"?,"open"}. close refuses a card that has an open child.
verb(d, "close.ts", `registerVerb({
	name: "close", summary: "Close a card", subverbs: ["card"],
	positionals: [{ name: "id", kind: "id" }],
	run(call) {
		const rows = readFileSync(call.map, "utf8").split("\\n").filter(Boolean).map((l) => JSON.parse(l));
		const id = call.positionals[0];
		if (rows.some((r) => r.parent === id && r.open)) {
			console.error("rule: a card with an open child cannot be closed");
			return 1;
		}
		writeFileSync(call.map, rows.map((r) => JSON.stringify(r.id === id ? { ...r, open: false } : r)).join("\\n") + "\\n");
		return 0;
	},
});`);
const rows = [
	{ id: "p", open: true }, { id: "c", parent: "p", open: true },
	{ id: "q", open: true }, { id: "r", parent: "q", open: false },
];
const p = project(rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
const before = log(p);
const usage = (r: { code: number | null; out: string }, what: string) => {
	check(r.code === 2, what + " exits 2: " + r.code + r.out);
	check(/werk close/.test(r.out) && /Usage/i.test(r.out), what + " shows usage: " + r.out);
	check(log(p) === before, what + " changed the map");
};
usage(werk(d, p, ["close", "card", "p", "--bogus"]), "unknown flag");
usage(werk(d, p, ["close", "card"]), "no id");
usage(werk(d, p, ["close", "bogus", "p"]), "unknown subverb");
const refused = werk(d, p, ["close", "card", "p"]);
check(refused.code === 1, "refused exits 1: " + refused.code + refused.out);
check(/open child/.test(refused.out), "states the rule: " + refused.out);
check(log(p) === before, "refused call changed the map");
const ok = werk(d, p, ["close", "card", "q"]);
check(ok.code === 0, "close without open child exits 0: " + ok.code + ok.out);
