import { BODY, check, decidedWithBody, finish, need, project, proposeBody, records, script, serveWithFake, until } from "./hh-lib38.ts";
const p = project();
decidedWithBody(p, "q", BODY);
decidedWithBody(p, "d", "Dep", [{ to: "q", why: "d takes the price" }]);
proposeBody(p, "q", ["One", "Two"], "Three");
const sc = script(p, { "amend-reviewer": [[{ run: { command: "werk rederive d --confirm q" } }]] });
const s = await serveWithFake(p, sc);
try {
	// the person accepts from the command line and states that the person asked for it
	const r = p.werk("accept", "q", "--actor", "you");
	need(r.code === 0, `accept from the command line: ${r.all}`);
	const ran = await until(() => records(sc).some((x) => x.kind === "run"));
	need(ran, `a reviewer ran: ${JSON.stringify(records(sc))}`);
	const all = records(sc);
	check(all.filter((x) => x.kind === "launch").length === 1, "one reviewer agent starts");
	check(JSON.stringify(all.find((x) => x.kind === "message")?.message).includes("#d"), "the prompt names D");
	check(!/STALE/.test(p.show("d")), `D shows no stale mark once the reviewer ends: ${p.show("d")}`);
} finally {
	await s.stop();
}
finish();
