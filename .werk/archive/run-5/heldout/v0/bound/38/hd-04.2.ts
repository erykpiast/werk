import { addVerb, copyOfCheckout, logOf, project, run } from "./hd-lib-C.ts";
import { check, finish, need } from "./hd-lib.ts";
const co = copyOfCheckout();
const p = project(co); // a map
addVerb(co, "close.ts", `import { readMap } from "../../map/log-file.ts";
registerVerb({
	name: "close", summary: "Close a card", subverbs: ["card"],
	positionals: [{ name: "id", kind: "id" }],
	run(call) {
		const id = call.positionals[0];
		const map = readMap(call.map);
		const open = [...map.nodes.values()].filter((n) => n.parent === id && n.status === "open");
		if (open.length > 0) { console.error("rule: card " + id + " has an open child " + open[0].id + ", so it cannot be closed"); return 1; }
		console.log("closed " + id);
		return 0;
	},
});`);
for (const [id, parent] of [["p", "what"], ["c", "p"], ["q", "what"]] as const) {
	need(run(co, p, ["add", id, "--title", "T " + id, "--parent", parent]).code === 0, "add " + id);
	need(run(co, p, ["accept", id, "--actor", "you"]).code === 0, "accept " + id);
}
const before = logOf(p);
const usage = (r: { code: number; all: string }, what: string) => {
	check(r.code === 2, what + " exits 2: " + r.code + r.all);
	check(/Usage: werk close\b/.test(r.all), what + " shows the usage line of close: " + r.all);
	check(logOf(p) === before, what + " changed the map");
};
const bad = run(co, p, ["close", "card", "p", "--bogus"]);
usage(bad, "unknown flag");
check(!/closed/.test(bad.all), "verb did not run on unknown flag");
usage(run(co, p, ["close", "card"]), "no id");
usage(run(co, p, ["close", "bogus", "p"]), "unknown subverb");
const refused = run(co, p, ["close", "card", "p"]);
check(refused.code === 1, "refused exits 1: " + refused.code + refused.all);
check(/open child/.test(refused.all), "states the rule: " + refused.all);
check(logOf(p) === before, "refused call changed the map");
const ok = run(co, p, ["close", "card", "q"]);
check(ok.code === 0, "close without open child exits 0: " + ok.code + ok.all);
finish();
