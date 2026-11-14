import { addVerb, cliCopy, runCli } from "./t9-lib04.ts";
import { done, must, ok, project } from "./t9-lib.ts";
import { join } from "node:path";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const d = cliCopy();
const p = project();
const marker = join(p.dir, "ran.txt");
// "close" refuses a card whose id starts with "open", and acts by writing a marker file.
addVerb(d, "close.ts", `registerVerb({
	name: "close", summary: "Close a card", subverbs: undefined,
	positionals: [{ name: "id", kind: "id" }],
	run: (call) => {
		appendFileSync(${JSON.stringify(marker)}, call.positionals[0] + "\\n");
		if (call.positionals[0].startsWith("open")) { console.error("refused: a card with an open child cannot be closed"); return 1; }
		return 0;
	},
});`);
addVerb(d, "sub.ts", `registerVerb({ name: "sub", summary: "Has subverbs", subverbs: ["go"], positionals: [{ name: "id", kind: "id" }], run: () => 0 });`);
const before = readFileSync(p.log, "utf8");
const bad = runCli(d, p.dir, ["close", "x", "--nope"]);
ok(bad.code === 2, `unknown flag exits 2, got ${bad.code}`);
ok(bad.all.includes("werk close <id>"), `usage line of close shown: ${bad.all}`);
ok(!existsSync(marker), "verb did not run on a bad call");
const noId = runCli(d, p.dir, ["close"]);
ok(noId.code === 2 && noId.all.includes("werk close <id>"), `no id exits 2 with usage: ${noId.code} ${noId.all}`);
// unknown subverb: a verb with subverbs; the step names `werk close` with an unknown subverb, so close must have subverbs
const sub = runCli(d, p.dir, ["sub", "bogus", "x"]);
ok(sub.code === 2 && sub.all.includes("werk sub <go>"), `unknown subverb exits 2 with usage: ${sub.code} ${sub.all}`);
const refused = runCli(d, p.dir, ["close", "open-parent"]);
ok(refused.code === 1, `refused rule exits 1, got ${refused.code}`);
ok(refused.all.includes("open child"), `output states the rule: ${refused.all}`);
const good = runCli(d, p.dir, ["close", "leaf"]);
ok(good.code === 0, `close on a card with no open child exits 0, got ${good.code}: ${good.all}`);
ok(readFileSync(p.log, "utf8") === before, "map unchanged");
done();
