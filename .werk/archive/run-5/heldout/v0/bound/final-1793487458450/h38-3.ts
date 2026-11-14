import { acceptInMap, check, DONE, finish, need, project, records, script, serveWithFake } from "./h38-lib.ts";
const p = project();
p.card("q", "We charge per seat");
p.card("d", "Invoices show the seat count");
p.run("link", "link", "d", "q", "--type", "depends_on", "--why", "d takes the seat price");
p.run("propose", "propose", "q", "--title", "We charge per active seat", "--why", "Count only active seats");
const sc = script(p, [[DONE]]);
const s = await serveWithFake(p, sc);
try {
	const r = await acceptInMap(s, "q");
	need(r.status === 200, `the accept in the map: ${r.status} ${await r.text()}`);
	// A reviewer, if one started, would show a launch record within a moment of the accept.
	await Bun.sleep(3000);
	const q = p.show("q");
	check(q.includes("We charge per active seat") && !/pending/i.test(q), `the title of Q shows the new words: ${q}`);
	check(records(sc).length === 0, `no reviewer agent starts: ${JSON.stringify(records(sc))}`);
	check(!/stale/i.test(p.show("d")), `D shows no stale mark: ${p.show("d")}`);
} finally {
	await s.stop();
}
finish();
