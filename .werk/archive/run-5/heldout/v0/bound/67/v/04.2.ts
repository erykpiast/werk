import { readFileSync } from "node:fs";
import { done, ok, project, run } from "./lib.ts";
import { copyWithVerbs, werkIn } from "./lib-g2.ts";

const close = `import { readMap } from "../../map/log-file.ts";
import { registerVerb } from "../registry.ts";
registerVerb({
	name: "close",
	summary: "Close a card that has no open child",
	subverbs: ["card"],
	positionals: [{ name: "id", kind: "id" }],
	run: (call) => {
		const [id] = call.positionals as [string];
		const map = readMap(call.map);
		for (const n of map.nodes.values()) {
			if (n.parent === id && !n.ghost && n.status === "open") {
				console.error("refused: " + id + " has the open child " + n.id + ": a card with an open child is not closed");
				return 1;
			}
		}
		console.log("closed " + id);
		return 0;
	},
});
`;
const app = copyWithVerbs({ "close.ts": close });
const p = project();
for (const [id, parent] of [["par", "what"], ["kid", "par"], ["solo", "what"]]) {
	run(p, ["add", id!, "--title", id!, "--why", "w", "--parent", parent!]);
	run(p, ["accept", id!, "--actor", "you"]);
}
const log = () => readFileSync(p.log, "utf8");
const before = log();
const x = (args: string[]) => werkIn(app, p, ["close", ...args]);

const flag = x(["card", "par", "--bogus"]);
ok(flag.code === 2, `unknown flag exits 2: ${flag.code} ${flag.all}`);
ok(/Usage: werk close/.test(flag.all), `usage line shown: ${flag.all}`);
ok(!/closed/.test(flag.out), "verb did not run");
const noId = x(["card"]);
ok(noId.code === 2 && /Usage: werk close/.test(noId.all), `no id exits 2 with usage: ${noId.code} ${noId.all}`);
const sub = x(["bogus", "par"]);
ok(sub.code === 2 && /Usage: werk close/.test(sub.all), `unknown subverb exits 2 with usage: ${sub.code} ${sub.all}`);
const bare = werkIn(app, p, ["close"]);
ok(bare.code === 2 && /Usage: werk close/.test(bare.all), `bare close exits 2 with usage: ${bare.code}`);
const refused = x(["card", "par"]);
ok(refused.code === 1, `open child exits 1: ${refused.code} ${refused.all}`);
ok(/open child/.test(refused.all), `rule is stated: ${refused.all}`);
ok(log() === before, "map unchanged");
const good = x(["card", "solo"]);
ok(good.code === 0, `no open child exits 0: ${good.code} ${good.all}`);
done();
