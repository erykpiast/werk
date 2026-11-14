import { addVerb, baseProject, check, cleanup, copyOfCheckout, finish, logOf, run } from "./bb-B-lib.ts";
const co = copyOfCheckout(null);
const proj = baseProject();
// "close" refuses when the card id is "parent" (it has an open child); the marker file shows the verb ran.
addVerb(co, "close.ts", `registerVerb({
	name: "close", summary: "Close a card", positionals: [{ name: "id", kind: "id" }], flags: { why: { kind: "text" } },
	run(call) {
		appendFileSync(call.map, '{"ranclose":"' + call.positionals[0] + '"}\\n');
		return 0;
	},
});`);
// Make the rule real: refuse a card with an open child, using a marker in the map log.
addVerb(co, "close.ts", `registerVerb({
	name: "close", summary: "Close a card", positionals: [{ name: "id", kind: "id" }], flags: { why: { kind: "text" } },
	subverbs: undefined,
	run(call) {
		const id = call.positionals[0];
		const log = readFileSync(call.map, "utf8");
		if (log.includes('"parent":"' + id + '"')) { console.error("refused: " + id + " has an open child"); return 1; }
		appendFileSync(call.map, '{"closed":"' + id + '"}\\n');
		return 0;
	},
});`);
addVerb(co, "grp.ts", `registerVerb({ name: "grp", summary: "Has subverbs", subverbs: ["a", "b"], run: () => 0 });`);
const { appendFileSync } = await import("node:fs");
appendFileSync(proj + "/.werk/log.jsonl", '{"id":"kid","parent":"mom"}\n{"id":"solo"}\n');
const before = logOf(proj);
const usage = /Usage: werk close/;

let r = run(co, proj, ["close", "mom", "--bogus"]);
check(r.code === 2 && usage.test(r.all), `bad flag: ${r.code} ${r.all}`);
check(logOf(proj) === before, "map changed after bad flag");
r = run(co, proj, ["close"]);
check(r.code === 2 && usage.test(r.all), `no id: ${r.code} ${r.all}`);
// unknown subverb: close has none, so use a verb with subverbs; the step says `werk close` with an unknown subverb.
r = run(co, proj, ["close", "frob", "extra"]);
check(r.code === 2 && usage.test(r.all), `extra word as unknown subverb: ${r.code} ${r.all}`);
check(logOf(proj) === before, "map changed after unreadable calls");
r = run(co, proj, ["close", "mom"]);
check(r.code === 1 && /open child/.test(r.all), `refused: ${r.code} ${r.all}`);
check(logOf(proj) === before, "map changed after refusal");
r = run(co, proj, ["close", "solo"]);
check(r.code === 0, `close ok: ${r.code} ${r.all}`);
cleanup(co, proj + "/..");
finish();
