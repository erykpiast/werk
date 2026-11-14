import { acceptInMap, check, finish, need, project, records, script, serveWithFake } from "./hh-lib38.ts";
const p = project();
p.card("q", ["--who", "me"]);
p.card("d", ["--who", "me"]);
need(p.werk("link", "d", "q", "--type", "depends_on", "--why", "d takes q").code === 0, "link d q");
const prop = p.werk("propose", "q", "--title", "New words of Q");
need(prop.code === 0, `propose on the open card: ${prop.all}`);
const sc = script(p, { "amend-reviewer": [[{ run: { command: "werk rederive d --confirm q" } }]] });
const s = await serveWithFake(p, sc);
try {
	const r = await acceptInMap(s, "q");
	need(r.status === 200, `the accept in the map is taken: ${r.status} ${await r.text()}`);
	// A reviewer would start within a moment of the accept; look for one for the same span as the positive steps allow at least.
	await Bun.sleep(3000);
	check(p.show("q").includes("New words of Q") && !/pending change/.test(p.show("q")), `the title of Q shows the new words: ${p.show("q")}`);
	check(records(sc).length === 0, `no reviewer agent starts: ${JSON.stringify(records(sc))}`);
	check(!/STALE/.test(p.show("d")), `D shows no stale mark: ${p.show("d")}`);
} finally {
	await s.stop();
}
finish();
