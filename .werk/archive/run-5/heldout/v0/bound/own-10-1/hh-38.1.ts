import { acceptInMap, BODY, check, decidedWithBody, finish, need, project, proposeBody, records, script, serveWithFake, until } from "./hh-lib38.ts";
const p = project();
decidedWithBody(p, "q", BODY, [], "We charge per seat");
// Q "We charge per seat", D "Invoices show the seat count" depends on Q
decidedWithBody(p, "d", "Dep", [{ to: "q", why: "d takes the seat price" }], "Invoices show the seat count");
proposeBody(p, "q", ["One", "Two"], "Three");
const sc = script(p, { "amend-reviewer": [[{ run: { command: "werk show d" } }, { run: { command: "werk rederive d --confirm q" } }]] });
const s = await serveWithFake(p, sc);
try {
	const r = await acceptInMap(s, "q");
	need(r.status === 200, `the accept in the map is taken: ${r.status} ${await r.text()}`);
	const ended = await until(() => records(sc).some((x) => x.kind === "run" && x.command === "werk rederive d --confirm q"));
	need(ended, `a reviewer ran: ${JSON.stringify(records(sc))}`);
	const all = records(sc);
	check(all.filter((x) => x.kind === "launch").length === 1, "one reviewer agent starts");
	const shown = String(all.find((x) => x.kind === "run" && x.command === "werk show d")?.stdout);
	check(/STALE from #q, amended/.test(shown), `D shows a stale mark with the trace amended: ${shown}`);
	const prompt = JSON.stringify(all.find((x) => x.kind === "message")?.message);
	check(prompt.includes("#d") && prompt.includes("Invoices show the seat count"), `prompt names D: ${prompt}`);
	check(prompt.includes("#q") && prompt.includes("We charge per seat"), "prompt names Q");
	check(prompt.includes("d takes the seat price"), "prompt shows the reason on the link");
	const after = p.show("d");
	check(!/STALE/.test(after), `after the reviewer ends D shows no stale mark: ${after}`);
	check(/\[decided\]/.test(p.show("q")), "Q is still decided");
} finally {
	await s.stop();
}
finish();
