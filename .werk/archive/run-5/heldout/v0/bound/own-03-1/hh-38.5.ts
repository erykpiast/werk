import { acceptInMap, BODY, check, decidedWithBody, finish, need, project, proposeBody, records, script, serveWithFake, until } from "./hh-lib38.ts";
const p = project();
decidedWithBody(p, "q", BODY);
decidedWithBody(p, "d", "Dep", [{ to: "q", why: "d takes the price" }]);
// W: an open card that depends on Q and stands on an open basis X
p.card("x", ["--who", "me"]);
p.card("w", ["--who", "me"]);
need(p.werk("link", "w", "q", "--type", "depends_on", "--why", "w takes q").code === 0, "link w q");
need(p.werk("link", "w", "x", "--type", "depends_on", "--why", "w takes x").code === 0, "link w x");
// P: a decided card that depends on Q and on Z; Z is postponed, so P carries a paused mark
decidedWithBody(p, "z", "Zed");
decidedWithBody(p, "p", "Pee", [{ to: "q", why: "p takes q" }, { to: "z", why: "p takes z" }]);
const rz = p.werk("reopen", "z", "--reason", "postponed", "--why", "later");
need(rz.code === 0, `postpone z: ${rz.all}`);
need(/paused/i.test(p.show("p")), `P carries a paused mark: ${p.show("p")}`);
need(/wait/i.test(p.show("w")), `W waits on its basis before the amend: ${p.show("w")}`);
proposeBody(p, "q", ["One", "Two"], "Three");
const sc = script(p, { "amend-reviewer": [[{ run: { command: "werk rederive d --confirm q" } }]] });
const s = await serveWithFake(p, sc);
try {
	const r = await acceptInMap(s, "q");
	need(r.status === 200, `the accept in the map is taken: ${r.status} ${await r.text()}`);
	need(await until(() => records(sc).some((x) => x.kind === "run")), `a reviewer ran: ${JSON.stringify(records(sc))}`);
	const prompt = JSON.stringify(records(sc).find((x) => x.kind === "message")?.message);
	check(prompt.includes("#d —") , `the prompt names D: ${prompt}`);
	check(!prompt.includes("#w —"), `the prompt does not ask for a review of W: ${prompt}`);
	const pShown = p.show("p");
	check(/paused/i.test(pShown), `the paused mark on P is still shown: ${pShown}`);
	const wShown = p.show("w");
	check(/wait/i.test(wShown), `W still shows that it waits for its basis: ${wShown}`);
} finally {
	await s.stop();
}
finish();
