import { acceptInMap, check, DONE, finish, need, project, records, script, serveWithFake, until } from "./h38-lib.ts";
const p = project();
p.decided("q", "We charge per seat", "One\n\nTwo");
p.decided("d", "Invoices show the seat count", "Dep", [["q", "d takes the seat price"]]);
p.amend("q");
// The scripted reviewer must confirm D, listing Q: the fake agent has a step for an event, an edit, an ask and a crash, none for a command.
const sc = script(p, [[DONE]]);
const s = await serveWithFake(p, sc);
try {
	const r = await acceptInMap(s, "q");
	need(r.status === 200, `the accept in the map: ${r.status} ${await r.text()}`);
	const staleAtOnce = p.show("d");
	check(/stale/i.test(staleAtOnce) && /amended/i.test(staleAtOnce), `D shows a stale mark with the trace amended: ${staleAtOnce}`);
	need(await until(() => records(sc).some((x) => x.kind === "message")), `a reviewer started: ${JSON.stringify(records(sc))}`);
	await Bun.sleep(1500);
	const all = records(sc);
	check(all.filter((x) => x.kind === "launch").length === 1, `one reviewer agent starts: ${JSON.stringify(all)}`);
	const prompt = JSON.stringify(all.find((x) => x.kind === "message"));
	check(prompt.includes("#d"), `the prompt names D: ${prompt}`);
	check(prompt.includes("#q"), `the prompt names Q: ${prompt}`);
	check(prompt.includes("d takes the seat price"), `the prompt shows the reason on the link between D and Q: ${prompt}`);
	const after = p.show("d");
	check(!/stale/i.test(after), `after the reviewer ends D shows no stale mark: ${after}`);
	check(/decided/.test(p.show("q")), "Q is still decided");
} finally {
	await s.stop();
}
finish();
