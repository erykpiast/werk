import { acceptInMap, BODY, check, decidedWithBody, finish, need, project, proposeBody, records, script, serveWithFake, until } from "./hh-lib38.ts";
const p = project();
decidedWithBody(p, "q", BODY);
decidedWithBody(p, "d", "Dep words", [{ to: "q", why: "d takes the price" }]);
proposeBody(p, "q", ["One", "Two"], "Three");
const ops = JSON.stringify([{ tag: "kept", old: "Dep words" }, { tag: "new", new: "Added by reviewer" }]);
const sc = script(p, {
	"amend-reviewer": [
		[
			{ run: { command: `werk propose d --ops '${ops}' --sentence "Q changed"` } },
			{ run: { command: "werk accept d --actor you" } },
		],
	],
});
const s = await serveWithFake(p, sc);
try {
	const r = await acceptInMap(s, "q");
	need(r.status === 200, `the accept in the map is taken: ${r.status} ${await r.text()}`);
	need(await until(() => records(sc).filter((x) => x.kind === "run").length === 2), `the reviewer ran both steps: ${JSON.stringify(records(sc))}`);
	const runs = records(sc).filter((x) => x.kind === "run");
	check(runs[0]?.code === 0, `the reviewer's proposal is taken: ${JSON.stringify(runs[0])}`);
	check(runs[1]?.code !== 0, `the attempt of the reviewer to accept is refused: ${JSON.stringify(runs[1])}`);
	const d = p.show("d");
	check(/pending change/.test(d) && d.includes("Dep words") && d.includes("Added by reviewer"), `the map shows a pending change on D beside its current words: ${d}`);
	check(/STALE/.test(d), "D keeps its stale mark");
	const page = (await (await fetch(`${s.url}${(await (await fetch(`${s.url}/projects`)).json())[0].address}api/html/card/d`)).text()).replace(/<[^>]+>/g, "");
	check(page.includes("Added by reviewer") && page.includes("Dep words"), `the card page shows the pending change beside the words: ${page.slice(0, 1500)}`);
	// the body keeps its old words: the new block is not part of the body
	const body = p.werk("show", "d").out.split("pending change")[0] ?? "";
	check(!body.includes("Added by reviewer"), "the body of D keeps its old words");
} finally {
	await s.stop();
}
finish();
